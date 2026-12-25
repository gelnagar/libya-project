"""A region file (archive/imagery/regions/<id>.json) and the ground data every step shares: coast, heights, reference pictures, pins."""
import json, math, os, subprocess, time, urllib.parse, urllib.request
from . import reference

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CACHE = os.environ.get('IMAGERY_CACHE', os.path.expanduser('~/.cache/libya-imagery'))
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.osm.jp/api/interpreter']
DEM = 'https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif'

def load(rid):
    r = json.load(open(f'{ROOT}/archive/imagery/regions/{rid}.json')); r.setdefault('layers', []); return r

def save(r):
    write_json(f'{ROOT}/archive/imagery/regions/{r["id"]}.json', r)

def write_json(path, obj):
    """Whole file or nothing, so a stopped run never leaves half a file."""
    os.makedirs(os.path.dirname(path), exist_ok=True); tmp = path + '.part'
    with open(tmp, 'w') as f:
        json.dump(obj, f, indent=1, ensure_ascii=False); f.write('\n')
    os.replace(tmp, path)

def get(url, path, data=None, timeout=120):
    if os.path.exists(path) and os.path.getsize(path):
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={'User-Agent': reference.UA}), timeout=timeout) as r, open(path + '.part', 'wb') as f:
        while (b := r.read(1 << 20)):
            f.write(b)
    os.replace(path + '.part', path); return path

def land(r, pad=.02):
    """Dry land inside the region's box. Kept with the region as a small file (<id>-land.geojson); made once from the OpenStreetMap
    coastline, where land is on the left of each line. A region with no coast is all land."""
    import shapely
    from shapely.geometry import LineString, Point, box, mapping, shape
    from shapely.ops import polygonize, unary_union
    p = f'{ROOT}/archive/imagery/regions/{r["id"]}-land.geojson'
    if os.path.exists(p):
        return shape(json.load(open(p))['geometry'])
    b = r['bbox']; B = box(b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad); raw = f'{CACHE}/ref/coast_{r["id"]}.json'
    q = f'[out:json][timeout:60];way["natural"="coastline"]({b[1] - pad},{b[0] - pad},{b[3] + pad},{b[2] + pad});out geom;'
    for k in range(6):
        try:
            W = json.load(open(get(OVERPASS[k % 3], raw, urllib.parse.urlencode({'data': q}).encode(), 60)))['elements']; break
        except Exception as e:
            if os.path.exists(raw):
                os.remove(raw)
            if k == 5:
                raise RuntimeError(f'the coastline could not be fetched ({type(e).__name__}); try again later')
            time.sleep(3 * k)
    L = [LineString([(c['lon'], c['lat']) for c in w['geometry']]) for w in W if len(w.get('geometry') or []) > 1]
    polys = list(polygonize(unary_union([l.intersection(B) for l in L] + [B.boundary]))); vote = [0.0] * len(polys)
    for l in L:
        c = list(l.coords)
        for (x0, y0), (x1, y1) in zip(c, c[1:]):
            n = math.hypot(x1 - x0, y1 - y0)
            for s in (1, -1):
                q = Point((x0 + x1) / 2 - s * (y1 - y0) / (n or 1) * 2e-5, (y0 + y1) / 2 + s * (x1 - x0) / (n or 1) * 2e-5)
                for i, g in enumerate(polys):
                    if n and g.contains(q):
                        vote[i] += s * n
    g = unary_union([q for i, q in enumerate(polys) if vote[i] > 0]) if L else B
    g = shapely.set_precision(g.simplify(5e-5), 1e-6)
    write_json(p, dict(type='Feature', properties=dict(source='OpenStreetMap coastline', licence='(c) OpenStreetMap contributors, ODbL 1.0', simplified_m=5), geometry=mapping(g))); return g

def heights(r):
    b = r['bbox']; out = []
    for la in range(math.floor(b[1] - .02), math.floor(b[3] + .02) + 1):
        for lo in range(math.floor(b[0] - .02), math.floor(b[2] + .02) + 1):
            n = f'Copernicus_DSM_COG_10_{"N" if la >= 0 else "S"}{abs(la):02d}_00_{"E" if lo >= 0 else "W"}{abs(lo):03d}_00_DEM'; p = f'{CACHE}/ref/dem_N{la:02d}_00_E{lo:03d}_00.tif'
            try:
                out.append(get(DEM.format(n=n), p))
            except urllib.error.HTTPError as e:
                if e.code not in (403, 404):      # squares that are all sea do not exist
                    raise
    return out

def picture(r, name, level, box=None, pad=.009):
    """A reference edition over the working window as one GeoTIFF, fetched once."""
    b = box or r['pilot_bbox']; b = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]; p = f'{CACHE}/ref/{r["id"]}_{name}_z{level}.tif'
    if not os.path.exists(p):
        n = reference.mosaic(name, b, level, f'{CACHE}/ref/tiles', p + '.part.tif')
        if n > 20:
            raise RuntimeError(f'{n} tiles of {name} are missing')
        os.replace(p + '.part.tif', p)
    return p

def pins(rid=None):
    P = json.loads(subprocess.run(['node', f'{ROOT}/scripts/imagery/pins.mjs'], capture_output=True, text=True, check=True).stdout)
    return [p for p in P if rid is None or p[1] == rid]

def km2(geom, lat):
    return geom.area * (math.pi / 180 * reference.R / 1000) ** 2 * math.cos(math.radians(lat))

def pick_window(r, area, sides=(3.0, 9.0), step=.1):
    """The window with `area` km2 of dry land (sea not counted) that holds the most pins of the region; the more compact one if equal."""
    import numpy as np, rasterio.features, rasterio.transform as T
    g = land(r); b = r['bbox']; lat = (b[1] + b[3]) / 2; kx, ky = 111.32 * math.cos(math.radians(lat)), 110.9; d = .05
    nx, ny = int((b[2] - b[0]) * kx / d), int((b[3] - b[1]) * ky / d); M = rasterio.features.rasterize([g], (ny, nx), transform=T.from_bounds(*b, nx, ny))[::-1]
    I = np.pad(M.cumsum(0).cumsum(1), ((1, 0), (1, 0))) * d * d; P = np.array([p[2:] for p in pins(r['id'])]); q = int(step / d); best = None
    h, _, _ = np.histogram2d((P[:, 1] - b[1]) * ky / d, (P[:, 0] - b[0]) * kx / d, bins=[np.arange(ny + 1), np.arange(nx + 1)]); J = np.pad(h.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    for w in np.arange(*sides, .5):
        for v in np.arange(*sides, .25):
            wi, hi = int(w / d), int(v / d)
            if w * v < area or wi >= nx or hi >= ny:
                continue
            box = lambda K: (K[hi:, wi:] - K[:-hi, wi:] - K[hi:, :-wi] + K[:-hi, :-wi])[::q, ::q]
            A, N = box(I), box(J); N = np.where((A >= area) & (A <= 1.03 * area), N, -1); i = np.unravel_index(N.argmax(), N.shape)
            if N[i] >= 0 and (best is None or (N[i], -w * v) > best[0]):
                y, x = i[0] * q * d, i[1] * q * d; best = ((N[i], -w * v), [round(b[0] + x / kx, 4), round(b[1] + y / ky, 4), round(b[0] + (x + w) / kx, 4), round(b[1] + (y + v) / ky, 4)], round(float(A[i]), 2))
    if best is None:
        raise RuntimeError('no window of that size fits')
    return dict(bbox=best[1], pins=int(best[0][0]), land_km2=best[2])
