"""A region file (archive/imagery/regions/<id>.json) and the ground data every step shares: coast, heights, reference pictures, pins."""
import hashlib, json, math, os, subprocess, time, urllib.parse, urllib.request
from . import reference

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CACHE = os.environ.get('IMAGERY_CACHE', os.path.expanduser('~/.cache/libya-imagery'))
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.osm.jp/api/interpreter']
DEM = 'https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif'
COVER = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{n}_Map.tif'

def ident(name):
    """'Al Bayda' -> 'bayda': the short name used for files."""
    return ''.join(c if c.isalnum() else '-' for c in name.lower()).strip('-').replace('al-', '', 1)

def load(rid):
    p = f'{ROOT}/archive/imagery/regions/{ident(rid)}.json'
    if not os.path.exists(p):
        raise SystemExit(f'"{rid}" has no settings file yet. Make one with: python3 -m scripts.imagery plan --region "{rid}" --area-km2 25 --write')
    r = json.load(open(p)); r.setdefault('layers', []); return r

def create(name, bbox=None, area=None):
    """A new region from a city name (the towns the site already cites a source for), a box (w,s,e,n) or a GeoJSON file with one area."""
    rid = ident(name); p = f'{ROOT}/archive/imagery/regions/{rid}.json'
    if os.path.exists(p):
        return load(rid)
    r = dict(id=rid, name=name)
    if area:
        from shapely.geometry import mapping, shape
        d = json.load(open(area)); g = shape((d['features'][0] if d.get('type') == 'FeatureCollection' else d).get('geometry') or d); bbox = g.bounds; r['area'] = mapping(g)
    if not bbox:
        T = json.loads(subprocess.run(['node', f'{ROOT}/scripts/imagery/pins.mjs', '--towns'], capture_output=True, text=True, check=True).stdout); key = lambda s: s.lower().replace('al-', '').replace('al ', '').strip()
        t = [t for t in T if key(t['name']) == key(name)]
        if not t:
            raise SystemExit(f'"{name}" is not one of the towns on the site ({", ".join(sorted(t["name"] for t in T))}). Give --bbox west,south,east,north or --geojson file.')
        r.update(name=t[0]['name'], centre=[t[0]['lon'], t[0]['lat']], centre_source=t[0]['source']); bbox = [t[0]['lon'] - .07, t[0]['lat'] - .06, t[0]['lon'] + .07, t[0]['lat'] + .06]
    r['bbox'] = [round(float(v), 4) for v in bbox]; r['layers'] = []; return r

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
        g = shape(json.load(open(p))['geometry']); return g.intersection(shape(r['area'])) if r.get('area') else g
    b = r['bbox']; B = box(b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad); raw = f'{CACHE}/ref/coast_{r["id"]}.json'
    q = f'[out:json][timeout:60];way["natural"="coastline"]({b[1] - pad},{b[0] - pad},{b[3] + pad},{b[2] + pad});out geom;'
    for k in range(6):
        try:
            W = json.load(open(get(OVERPASS[k % 3], raw, urllib.parse.urlencode({'data': q}).encode(), 60)))
            if W.get('remark'):                              # "runtime error: ... timed out": an empty answer that does not mean "no coast"
                raise RuntimeError(W['remark'])
            W = W['elements']; break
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
    write_json(p, dict(type='Feature', properties=dict(source='OpenStreetMap coastline', licence='(c) OpenStreetMap contributors, ODbL 1.0', simplified_m=5), geometry=mapping(g))); return g.intersection(shape(r['area'])) if r.get('area') else g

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
    b = box or r['pilot_bbox']; b = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]; p = f'{CACHE}/ref/{r["id"]}_{name}_z{level}_{hashlib.sha256(json.dumps(b).encode()).hexdigest()[:8]}.tif'      # the name says which box, so another window never gets the old one
    if not os.path.exists(p):
        n = reference.mosaic(name, b, level, f'{CACHE}/ref/tiles', p + '.part.tif')
        if n > 20:
            raise RuntimeError(f'{n} tiles of {name} are missing')
        os.replace(p + '.part.tif', p)
    return p

def pins(b=None):
    """The map's pins as [id, region, lon, lat], all or those inside a box."""
    P = json.loads(subprocess.run(['node', f'{ROOT}/scripts/imagery/pins.mjs'], capture_output=True, text=True, check=True).stdout)
    return [p for p in P if b is None or b[0] <= p[2] <= b[2] and b[1] <= p[3] <= b[3]]

def km2(geom, lat):
    return geom.area * (math.pi / 180 * reference.R / 1000) ** 2 * math.cos(math.radians(lat))

def land_use(r, b=None, around=250):
    """How the land inside box b is used today: shares of urban, suburban and rural, and the classes as a grid (1, 2, 3; 0 = sea) with its
    transform. Urban: at least half of the square of 500 m around a spot is built up; rural: less than a tenth.
    Source: ESA WorldCover 2021, 10 m, CC BY 4.0."""
    import cv2, numpy as np, rasterio, rasterio.features, rasterio.merge
    b = b or r['pilot_bbox']; p = .005; B = (b[0] - p, b[1] - p, b[2] + p, b[3] + p); F = []
    for la in range(math.floor(B[1] / 3) * 3, math.ceil(B[3]), 3):
        for lo in range(math.floor(B[0] / 3) * 3, math.ceil(B[2]), 3):
            n = f'{"N" if la >= 0 else "S"}{abs(la):02d}{"E" if lo >= 0 else "W"}{abs(lo):03d}'
            try:
                F.append(get(COVER.format(n=n), f'{CACHE}/ref/cover_{n}.tif'))
            except urllib.error.HTTPError as e:
                if e.code not in (403, 404):
                    raise
    a, t = rasterio.merge.merge(F, bounds=B); a = a[0]; L = rasterio.features.rasterize([land(r)], a.shape, transform=t).astype(np.float32)
    k = tuple(2 * int(around / v) + 1 for v in (t.a * 111320 * math.cos(math.radians(b[1])), -t.e * 110900)); f = lambda m: cv2.boxFilter(m, -1, k, normalize=False, borderType=cv2.BORDER_CONSTANT)
    q = f((a == 50) * L) / np.maximum(f(L), 1); c = np.where(L == 0, 0, np.where(q >= .5, 1, np.where(q >= .1, 2, 3))).astype(np.uint8)
    y, x = np.mgrid[0:a.shape[0], 0:a.shape[1]] + .5; i = (t.c + t.a * x >= b[0]) & (t.c + t.a * x <= b[2]) & (t.f + t.e * y >= b[1]) & (t.f + t.e * y <= b[3]); n = max(1, int(((c > 0) & i).sum()))
    return {w: round(float(((c == j + 1) & i).sum()) / n, 3) for j, w in enumerate(('urban', 'suburban', 'rural'))}, c, t

def pick_window(r, area, sides=(3.0, 9.0), step=.1):
    """The window with `area` km2 of dry land (sea not counted) that holds the most pins; the more compact one if equal, then the one
    nearest the middle of the place."""
    import numpy as np, rasterio.features, rasterio.transform as T
    g = land(r); b = r['bbox']; lat = (b[1] + b[3]) / 2; kx, ky = 111.32 * math.cos(math.radians(lat)), 110.9; d = .05
    nx, ny = int((b[2] - b[0]) * kx / d), int((b[3] - b[1]) * ky / d); M = rasterio.features.rasterize([g], (ny, nx), transform=T.from_bounds(*b, nx, ny))[::-1]
    I = np.pad(M.cumsum(0).cumsum(1), ((1, 0), (1, 0))) * d * d; P = np.array([p[2:] for p in pins(b)]).reshape(-1, 2); q = int(step / d); best = None; mid = r.get('centre') or [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; cx, cy = (mid[0] - b[0]) * kx, (mid[1] - b[1]) * ky
    h, _, _ = np.histogram2d((P[:, 1] - b[1]) * ky / d, (P[:, 0] - b[0]) * kx / d, bins=[np.arange(ny + 1), np.arange(nx + 1)]); J = np.pad(h.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    for w in np.arange(*sides, .5):
        for v in np.arange(*sides, .25):
            wi, hi = int(w / d), int(v / d)
            if w * v < area or wi >= nx or hi >= ny:
                continue
            box = lambda K: (K[hi:, wi:] - K[:-hi, wi:] - K[hi:, :-wi] + K[:-hi, :-wi])[::q, ::q]
            A, N = box(I), box(J); Y, X = np.mgrid[0:N.shape[0], 0:N.shape[1]] * q * d; far = np.hypot(X + w / 2 - cx, Y + v / 2 - cy)
            N = np.where((A >= area) & (A <= 1.03 * area), N - far / 1000, -1); i = np.unravel_index(N.argmax(), N.shape); s = (round(float(N[i] + far[i] / 1000)), -w * v, -float(far[i]))
            if N[i] > -.9 and (best is None or s > best[0]):
                y, x = i[0] * q * d, i[1] * q * d; best = (s, [round(float(q), 4) for q in (b[0] + x / kx, b[1] + y / ky, b[0] + (x + w) / kx, b[1] + (y + v) / ky)], round(float(A[i]), 2))
    if best is None:
        raise RuntimeError('no window of that size fits')
    return dict(bbox=best[1], pins=int(best[0][0]), land_km2=best[2])
