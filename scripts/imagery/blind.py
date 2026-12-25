"""A check by eye that cannot be waved through: pairs of pictures (old film, today) in which the film has been moved by a hidden amount.
A reader who really finds the same corner in both pictures gives back that amount plus the layer's true error; one who only says
"looks fine" does not.
  python3 -m scripts.imagery.blind make  <region> <folder> <key file> [points per layer] [layer] [other layer] [spots.json]
                                           pictures in <folder>/<layer>/, the hidden key elsewhere. With an other layer, one that passed on
                                           today's picture, the film is shown beside that date instead: for ground that was rebuilt since.
                                           With spots ([[lon, lat, what], ...], chosen by somebody who saw only the film) more pairs are added
                                           there, in larger pictures: for film where a random spot shows mostly roofs and trees
  python3 -m scripts.imagery.blind zoom  <picture.png> <east> <north> <out.png>            the 40 m around a spot, enlarged, with its own scale
  python3 -m scripts.imagery.blind score <region> <folder> <key file>                      reads <folder>/<layer>/answers*.json, writes checks.read_by_eye
                                           (or checks.read_by_eye_on_a_checked_date)"""
import glob, json, math, os, sys
import numpy as np
from . import accuracy as acc, align, film, pipeline as pl, reference, region as reg

SIDE, PX = 160.0, .25      # metres across, metres per pixel
SURE = .5                  # a reading to which its own reader gives less than even odds is kept on file but does not count, for or against

def frame(g, side, step, zero=(0.0, 0.0)):
    """Picture with a scale in metres on all four sides and thin lines, zero in the middle: east to the right, north up."""
    import cv2
    n, m = g.shape[0], 46; o = np.full((n + 2 * m, n + 2 * m, 3), 255, np.uint8); o[m:-m, m:-m] = g if g.ndim == 3 else g[..., None]; k = n / side
    for i in range(math.ceil((zero[0] - side / 2) / step), math.floor((zero[0] + side / 2) / step) + 1):
        x = int(round(m + (i * step - zero[0] + side / 2) * k)); cv2.line(o, (x, m), (x, m + n), (0, 220, 255) if i else (0, 90, 255), 1)
        for y in (m - 14, m + n + 28):
            cv2.putText(o, f'{i * step:g}', (x - 14, y), cv2.FONT_HERSHEY_SIMPLEX, .5, (0, 0, 0), 1, cv2.LINE_AA)
    for i in range(math.ceil((zero[1] - side / 2) / step), math.floor((zero[1] + side / 2) / step) + 1):
        y = int(round(m + (side / 2 - i * step + zero[1]) * k)); cv2.line(o, (m, y), (m + n, y), (0, 220, 255) if i else (0, 90, 255), 1)
        for x in (4, m + n + 6):
            cv2.putText(o, f'{i * step:g}', (x, y + 5), cv2.FONT_HERSHEY_SIMPLEX, .5, (0, 0, 0), 1, cv2.LINE_AA)
    return o

def chip(d, bands, c, k, shift=(0.0, 0.0), side=None):
    """side x side metres around ground point c (web-map metres); what is drawn appears moved by shift (true metres east, north)."""
    import cv2
    from rasterio.windows import Window
    side = side or SIDE; t = d.transform; n = int(side / PX); px = t.a * k; u, v = ~t * (c[0] - shift[0] / k, c[1] - shift[1] / k); w = int(side / px / 2) + 6; x0, y0 = int(u) - w, int(v) - w
    a = d.read(bands, window=Window(x0, y0, 2 * w, 2 * w), boundless=True, fill_value=0).transpose(1, 2, 0); j = (np.arange(n) + .5 - n / 2) * PX / px
    mx, my = np.meshgrid((u - x0 + j - .5).astype(np.float32), (v - y0 + j - .5).astype(np.float32)); return cv2.remap(np.ascontiguousarray(a), mx, my, cv2.INTER_CUBIC)

def make(rid, folder, keyfile, n=24, only=None, other=None, spots=None):
    import cv2, rasterio
    from shapely.geometry import Point, shape
    r = reg.load(rid); key = json.load(open(keyfile)) if spots else {}; side = 1.5 * SIDE if spots else SIDE; site = r['reference']['site']; k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); land = reg.land(r); O = other and json.load(open(pl.LAY.format(rid, other))); beside = other[-7:] if other else 'today'
    for p in sorted(glob.glob(pl.LAY.format(rid, only or '*'))):
        l = json.load(open(p)); rng = np.random.default_rng(); d = f'{folder}/{l["id"]}'; os.makedirs(d, exist_ok=True); k0 = key.get(l['id'], {})
        if spots and (k0.get('picture_sha256'), k0.get('other_sha256')) != (l['picture']['sha256'], O and O['picture']['sha256']):
            raise SystemExit(f"{l['id']}: the first pairs were cut from other pictures than these; pairs added to them would be scored against the wrong ones. Start a new folder and key.")
        if not spots and glob.glob(d + '/answers*.json'):
            raise SystemExit(f'{d} already holds answers to other pairs: they would be scored against new hidden amounts. Take a new folder.')
        cov = shape(l['coverage']).intersection(land); cov = (cov.intersection(shape(O['coverage'])) if O else cov).buffer(-.0009); b = cov.bounds
        with rasterio.open(f'{reg.CACHE}/work/{rid}/{l["id"]}.tif') as f, rasterio.open(f'{reg.CACHE}/work/{rid}/{other}.tif' if other else reg.picture(r, site, 17)) as m:
            B = [1] if other else [1, 2, 3]; cell = {}       # spread over the area: the most built-up of some random spots in each of n cells
            for _ in range(0 if spots else 60 * n):
                q = (rng.uniform(b[0], b[2]), rng.uniform(b[1], b[3]))
                if not cov.contains(Point(*q)):
                    continue
                c = reference.merc(*q); g = chip(f, [1], c, k); h = chip(m, B, c, k); e = min(cv2.Laplacian(cv2.GaussianBlur(z, (0, 0), 5), cv2.CV_32F).std() for z in (g, h if other else cv2.cvtColor(h, cv2.COLOR_RGB2GRAY)))
                i = (int((q[0] - b[0]) / (b[2] - b[0]) * 4), int((q[1] - b[1]) / (b[3] - b[1]) * math.ceil(n / 4)))
                if e > cell.get(i, (0,))[0]:
                    cell[i] = (e, c)
            C = key[l['id']]['points'] if spots else []; at = [c for _, c in sorted(cell.values(), key=lambda v: -v[1][1])]
            for q in json.load(open(spots)) if spots else []:         # never in the middle, or its place in the film picture would give the hidden amount away
                at.append(np.array(reference.merc(*q[:2])) + rng.uniform(-40, 40, 2) / k)
            for c in at:
                q = reference.lonlat(*c); s = rng.uniform(-12, 12, 2).round(2); g = chip(f, [1], c, k, s, side); h = chip(m, B, c, k, side=side); h = film.stretch(h) if other else h[..., ::-1]; no = f'{len(C) + 1:02d}'
                cv2.imwrite(f'{d}/{no}-old.png', frame(film.stretch(g), side, 20)); cv2.imwrite(f'{d}/{no}-{beside}.png', frame(h, side, 20)); C.append(dict(point=no, lon=round(float(q[0]), 6), lat=round(float(q[1]), 6), moved_east=float(s[0]), moved_north=float(s[1])))
        key[l['id']] = dict(picture_sha256=l['picture']['sha256'], points=C, **(dict(other=other, other_sha256=O['picture']['sha256']) if other else {})); print(l['id'], len(C), 'pairs')
    json.dump(key, open(keyfile, 'w'), indent=1)

def zoom(src, east, north, out, side=40.0):
    import cv2
    a = cv2.imread(src)[46:-46, 46:-46]; n = a.shape[0]; w = int(side / PX); x = int(np.clip(n / 2 + east / PX - w / 2, 0, n - w)); y = int(np.clip(n / 2 - north / PX - w / 2, 0, n - w)); e0, n0 = (x + w / 2 - n / 2) * PX, (n / 2 - y - w / 2) * PX
    # the thin lines of the first picture are left where they are; the new scale is read at the edges
    cv2.imwrite(out, frame(cv2.resize(a[y:y + w, x:x + w], (800, 800), interpolation=cv2.INTER_CUBIC), side, 5, (e0, n0)))

def score(rid, folder, keyfile):
    key = json.load(open(keyfile)); out = {}
    for lay, k in key.items():
        K = {q['point']: q for q in k['points']}; rows, looked = [], set()
        for f in sorted(glob.glob(f'{folder}/{lay}/answers*.json')):
            for a in json.load(open(f)):
                q = K.get(str(a.get('point')).zfill(2))
                if not q:
                    continue
                looked.add(q['point'])
                for o, t, w in (('old', 'today', 'feature'), ('old2', 'today2', 'feature2')):
                    if a.get(o) and a.get(t):
                        d = np.array(a[o], float) - np.array(a[t], float); e = d - (q['moved_east'], q['moved_north'])
                        rows.append(dict(point=q['point'], lon=q['lon'], lat=q['lat'], feature=(a.get(w) or '')[:120], moved=[q['moved_east'], q['moved_north']], read=d.round(2).tolist(), error_east_m=round(float(e[0]), 2), error_north_m=round(float(e[1]), 2), error_m=round(float(np.hypot(*e)), 2), sure=a.get('sure'), counts=(a.get('sure') or 0) >= SURE))
        if not looked:
            continue
        E = np.array([[q['error_east_m'], q['error_north_m']] for q in rows if q['counts']]).reshape(-1, 2); seen = {q['point'] for q in rows if q['counts']}; any_ = {q['point'] for q in rows}; st = acc.stats(E) if len(E) else {}
        p = pl.LAY.format(rid, lay); rec = json.load(open(p)); other = k.get('other'); O = other and json.load(open(pl.LAY.format(rid, other)))
        out[lay] = read = dict(method=f"same ground feature read by eye in the film and in {other or "today's picture"}, the film moved by a hidden amount of up to 17 m", pairs=len(looked), read=len(seen), corners=len(E), unsure=len(any_ - seen), no_common_feature=len(looked - any_), median_m=st.get('median_m'), p90_m=st.get('p90_m'), max_m=st.get('max_m'),
                               bias_east_m=round(float(np.median(E[:, 0])), 2) if len(E) else None, bias_north_m=round(float(np.median(E[:, 1])), 2) if len(E) else None)
        stands = not O or O['picture']['sha256'] == k['other_sha256'] and (O.get('checks') or {}).get('judged_on') == "today's picture" and O['checks']['passed']
        if O and stands:                                     # that date's own distance from today's picture belongs to the sum
            own = O['checks']['against_todays_picture']; read.update(reference=other, other_sha256=k['other_sha256'], **{f'{f}_alone': read[f] for f in ('median_m', 'p90_m')}, **{f: round(math.hypot(read[f], own[f]), 2) if len(E) else None for f in ('median_m', 'p90_m')})
        read['rows'] = rows
        if rec['picture']['sha256'] == k['picture_sha256'] and rec.get('checks') and stands:
            from . import validate
            rec['checks']['read_by_eye_on_a_checked_date' if O else 'read_by_eye'] = dict(read, picture_sha256=k['picture_sha256']); validate.settle(rec, pl.limits(reg.load(rid))); reg.write_json(p, rec); validate.witnesses(reg.load(rid))
        else:
            print(lay, 'NOT WRITTEN: its picture, or the date it was read beside, is no longer the one the pairs were cut from')
        print(lay, {x: v for x, v in read.items() if x not in ('rows', 'method')})
    return out

if __name__ == '__main__':
    a = sys.argv[1:]
    {'make': lambda: make(a[1], a[2], a[3], int(a[4]) if len(a) > 4 else 24, *a[5:8]), 'zoom': lambda: zoom(a[1], float(a[2]), float(a[3]), a[4]), 'score': lambda: score(a[1], a[2], a[3])}[a[0]]()
