"""The accuracy, coverage and resolution report of a region, written from the records (no number is typed by hand).
python3 -m scripts.imagery report --region <region>  ->  archive/imagery/reports/<region>/README.md with its figures"""
import csv, json, math, os, sys
import numpy as np
from . import align, export, pipeline as pl, reference, region as reg

INK, SOFT, SURFACE, BLUE = '#191919', '#666666', '#ffffff', '#257de0'
RAMP = [(1, '#a8cdf5'), (2, '#5ea2ea'), (4, '#257de0'), (8, '#124a8c'), (1e9, '#ec4647')]     # one hue, light to dark; the last is past the limit

def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (5, 3, 1))                                          # OpenCV order

def points(l):
    """Every matched window of a layer: lon, lat, and how far it lies off in a map that never saw it (true metres, the middle of its points)."""
    W = {}
    for a in l['alignment']:
        for q in csv.DictReader(open(f"{reg.ROOT}/{a['control_file']}")):
            W.setdefault((a['scene'], q['window']), []).append([float(q[k]) for k in ('lon', 'lat', 'error_east_m', 'error_north_m')])
    return np.array([(*np.mean(v, 0)[:2], math.hypot(*np.median(v, 0)[2:])) for v in W.values()])

def before(r):
    """Which of the site's other historical layers reach into this window, by their own outlines."""
    from shapely.geometry import box
    t = open(reg.ROOT + '/public/data/overlays.js', encoding='utf8').read(); O = json.loads(t[t.index('['):t.index('];') + 1]); W = box(*r['pilot_bbox'])
    return [o['id'] for o in O if not os.path.exists(pl.LAY.format(r['id'], o['id'])) and box(o['bounds'][0][1], o['bounds'][0][0], o['bounds'][1][1], o['bounds'][1][0]).intersects(W)]

def spread(r, L):
    """Where the work went: the land of the window, and every date's matched squares, by how built up the place is today."""
    s, c, t = reg.land_use(r); out = [('Land in the window', [100 * s[k] for k in ('urban', 'suburban', 'rural')], None)]
    for l in L:
        q = [(float(v['lon']), float(v['lat'])) for a in l['alignment'] for v in csv.DictReader(open(f"{reg.ROOT}/{a['control_file']}"))]; n = np.zeros(4, int)
        for lo, la in q:
            x, y = (int(v) for v in ~t * (lo, la)); n[c[min(max(y, 0), c.shape[0] - 1), min(max(x, 0), c.shape[1] - 1)]] += 1
        out.append((f"{l['date']}: squares matched", list(100 * n[1:] / max(1, n[1:].sum())), int(n[1:].sum())))
    return out

def text(im, s, xy, size=.5, color=INK, weight=1):
    import cv2
    cv2.putText(im, s, xy, cv2.FONT_HERSHEY_SIMPLEX, size, rgb(color), weight, cv2.LINE_AA)

def ground(r, W=420):
    """Today's picture of the window in pale grey, W pixels wide: (picture, lon/lat -> pixel, pixels per web-map metre, its west and north edge)."""
    import cv2, rasterio
    b = r['pilot_bbox']; x0, y1 = reference.merc(b[0], b[1]); x1, y0 = reference.merc(b[2], b[3]); y0, y1 = max(y0, y1), min(y0, y1); s = W / (x1 - x0); H = int((y0 - y1) * s)
    with rasterio.open(reg.picture(r, r['reference']['site'], 17)) as d:
        a, e = (int(v) for v in ~d.transform * (x0, y0)); c, f = (int(v) for v in ~d.transform * (x1, y1)); base = d.read([1, 2, 3], window=((e, f), (a, c)), out_shape=(3, H, W)).transpose(1, 2, 0)
    g = cv2.cvtColor(base, cv2.COLOR_RGB2GRAY); return cv2.cvtColor((g * .35 + 160).clip(0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR), lambda lo, la: tuple(int(round(v)) for v in ((reference.merc(lo, la)[0] - x0) * s, (y0 - reference.merc(lo, la)[1]) * s)), s, (x0, y0)

def pixel_size(r, a):
    """How large one scan pixel of a frame is on the ground, from its matched points: a function of web-map positions giving
    (size in m, shorter side, longer side), and the points themselves."""
    k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); Q = [q for q in csv.DictReader(open(f"{reg.ROOT}/{a['control_file']}")) if q['in_picture_map'] == '1']
    G = np.array([reference.merc(float(q['lon']), float(q['lat'])) for q in Q]); F = np.array([[float(q['film_x']), float(q['film_y'])] for q in Q]); c, s = G.mean(0), G.std(0)
    f = lambda g: (lambda x, y: np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], 1))(*((g - c) / s).T); K = np.linalg.lstsq(f(G), F, rcond=None)[0]
    def size(g):
        J = np.stack([f(g + (1, 0)) @ K - f(g) @ K, f(g + (0, 1)) @ K - f(g) @ K], 2) / k; v = 1 / np.linalg.svd(J, compute_uv=False); return np.sqrt(v[:, 0] * v[:, 1]), v[:, 0], v[:, 1]
    return size, G

STEPS = [(.8, '#d6e8fb'), (.85, '#a8cdf5'), (.9, '#5ea2ea'), (.95, '#257de0'), (1e9, '#124a8c')]     # one hue, darker is coarser

def resolution_map(r, L, out):
    """One small map per frame: metres on the ground for one scan pixel, within 500 m of its matched points."""
    import cv2
    g, xy, s, (x0, y0) = ground(r); H, W = g.shape[:2]; k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); n = 6; X, Y = np.meshgrid(np.arange(n / 2, W, n), np.arange(n / 2, H, n)); P = []
    for l in L:
        for a in l['alignment']:
            size, G = pixel_size(r, a); q = np.stack([X.ravel() / s + x0, y0 - Y.ravel() / s], 1); v, u, w = size(q); near = np.array([np.hypot(*(G - p).T).min() * k < 500 for p in q]); m = g.copy(); fill = g.copy()
            for x, y, e, ok in zip(X.ravel(), Y.ravel(), v, near):
                if ok:
                    fill[int(y - n / 2):int(y + n / 2), int(x - n / 2):int(x + n / 2)] = rgb(next(h for t, h in STEPS if e <= t))
            m = cv2.addWeighted(fill, .72, g, .28, 0); t = np.full((94, W, 3), 255, np.uint8); text(t, l['date'], (2, 26), .8, INK, 2); text(t, f"frame {a['scene']}", (2, 52), .5, SOFT)
            text(t, f"{v[near].min():.2f} to {v[near].max():.2f} m; pixel about {np.median(u[near]):.2f} x {np.median(w[near]):.2f} m", (2, 78), .5, SOFT); P += [np.vstack([t, m]), np.full((H + 94, 18, 3), 255, np.uint8)]
    im = np.hstack(P[:-1]); key = np.full((54, im.shape[1], 3), 255, np.uint8); x = 2; text(key, 'One film pixel on the ground:', (x, 34), .55, SOFT); x += 290
    for i, (v, h) in enumerate(STEPS):
        cv2.rectangle(key, (x - 8, 20), (x + 10, 38), rgb(h), -1); text(key, ('up to ' if i == 0 else 'to ') + f'{v:.2f} m' if v < 1e8 else 'more than 0.95 m', (x + 18, 34), .55); x += 145
    cv2.imwrite(out, np.vstack([key, im]), [cv2.IMWRITE_PNG_COMPRESSION, 9])

def coverage_map(r, L, out):
    """One small map per date: what was photographed, and every matched window by its error when it was left out."""
    import cv2
    from shapely.geometry import shape
    g, xy, s, _ = ground(r); H, W = g.shape[:2]; k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); P = []
    for l in L:
        m = g.copy(); q = shape(l['coverage']); fill = m.copy()
        for p in getattr(q, 'geoms', [q]):
            cv2.fillPoly(fill, [np.array([xy(*v[:2]) for v in p.exterior.coords])], rgb(BLUE))
        m = cv2.addWeighted(fill, .16, m, .84, 0)
        for p in getattr(q, 'geoms', [q]):
            cv2.polylines(m, [np.array([xy(*v[:2]) for v in p.exterior.coords])], True, rgb(BLUE), 2, cv2.LINE_AA)
        for lo, la, er in points(l):
            c = next(h for v, h in RAMP if er <= v); cv2.circle(m, xy(lo, la), 7, rgb(SURFACE), -1, cv2.LINE_AA); cv2.circle(m, xy(lo, la), 5, rgb(c), -1, cv2.LINE_AA)
        km = 1000 / k * s; cv2.line(m, (14, H - 16), (14 + int(km), H - 16), rgb(INK), 3); text(m, '1 km', (18, H - 24), .5)
        t = np.full((70, W, 3), 255, np.uint8); text(t, l['date'], (2, 26), .8, INK, 2); text(t, f"{l['coverage_land_km2']} km2 of land, {len(points(l))} windows", (2, 54), .5, SOFT); P += [np.vstack([t, m]), np.full((H + 70, 18, 3), 255, np.uint8)]
    im = np.hstack(P[:-1]); key = np.full((54, im.shape[1], 3), 255, np.uint8); x = 2; text(key, 'Error of each window:', (x, 34), .55, SOFT); x += 250
    for i, (v, h) in enumerate(RAMP):
        n = f"{'up to' if i == 0 else 'to'} {v:g} m" if v < 1e8 else 'more than 8 m'; cv2.circle(key, (x, 29), 7, rgb(h), -1, cv2.LINE_AA); text(key, n, (x + 14, 34), .55); x += 130
    cv2.imwrite(out, np.vstack([key, im]), [cv2.IMWRITE_PNG_COMPRESSION, 9])

def detail_strip(r, L, at, out, side=220):
    """The same spot in every date and today, each at the pixel size the site delivers."""
    import cv2, rasterio
    from . import blind, film
    k = align.scale_at(at[1]); c = reference.merc(*at); T = []
    for l in L:
        with rasterio.open(f"{reg.CACHE}/work/{r['id']}/{l['id']}.tif") as d:
            T.append((l['date'][:4], f"film pixel {min(l['film_pixel_m']):.2f} m", cv2.cvtColor(film.stretch(blind.chip(d, [1], c, k, side=side)), cv2.COLOR_GRAY2BGR)))
    with rasterio.open(reg.picture(r, r['reference']['site'], 17)) as d:
        T.append(('today', 'for comparison', blind.chip(d, [1, 2, 3], c, k, side=side)[..., ::-1]))
    P = []
    for a, b, im in T:
        im = cv2.resize(im, (420, 420), interpolation=cv2.INTER_AREA); t = np.full((64, 420, 3), 255, np.uint8); text(t, a, (2, 26), .8, INK, 2); text(t, b, (2, 52), .5, SOFT); P += [np.vstack([t, im]), np.full((484, 12, 3), 255, np.uint8)]
    cv2.imwrite(out, np.hstack(P[:-1]), [cv2.IMWRITE_JPEG_QUALITY, 88])

def far_points(r, L, out, side=120, most=8):
    """Every point that a check found further off than the limit: rows (date, compared with, lon, lat, metres, matches), and a picture of
    the furthest ones - the layer and what it was compared with, side by side - so that somebody can see what each one is."""
    import cv2, rasterio
    from . import blind, film
    T, P = [], []
    for l in L:
        for c in ('against_todays_picture', 'against_a_checked_date'):
            q = (l.get('checks') or {}).get(c) or {}; T += [(l, q['reference'], *v) for v in q.get('far_points', [])]
    T.sort(key=lambda t: (t[0]['date'], -t[4])); shown = []
    for l, ref, lo, la, off, n in T:
        k = align.scale_at(la); c = reference.merc(lo, la)
        if len(shown) >= most or any(l is q[0] and ref == q[1] and math.hypot(c[0] - q[2][0], c[1] - q[2][1]) * k < 150 for q in shown):
            continue                                         # points next to one another are one place
        shown.append((l, ref, c)); row = []
        for name, p, b in ((l['date'], f"{reg.CACHE}/work/{r['id']}/{l['id']}.tif", [1]), (ref, reg.picture(r, ref, 17) if ref == r['reference']['site'] else f"{reg.CACHE}/work/{r['id']}/{ref}.tif", [1, 2, 3] if ref == r['reference']['site'] else [1])):
            with rasterio.open(p) as d:
                g = blind.chip(d, b, c, k, side=side)
            g = cv2.resize(blind.frame(g[..., ::-1] if len(b) == 3 else film.stretch(g), side, 10), (420, 420), interpolation=cv2.INTER_AREA); t = np.full((34, 420, 3), 255, np.uint8); text(t, f'{name}' + (f': {off:g} m off' if name == l['date'] else ''), (2, 24), .55, INK); row.append(np.vstack([t, g]))
        P.append(np.hstack(row))
    if P:
        P += [np.full_like(P[0], 255)] * (len(P) % 2); cv2.imwrite(out, np.vstack([np.hstack(P[i:i + 2]) for i in range(0, len(P), 2)]), [cv2.IMWRITE_JPEG_QUALITY, 86])
    elif os.path.exists(out):
        os.remove(out)
    return T, len(shown)

def main(rid):
    r = reg.load(rid); L = sorted(export.layers(rid), key=lambda l: l['date']); d = f'{reg.ROOT}/archive/imagery/reports/{rid}'; os.makedirs(d, exist_ok=True); o = []; w = o.append; f = lambda v: '-' if v is None else f'{v:g}'; said = lambda l: (l.get('checks') or {}).get('error_for_readers') or l['stated_error']
    coverage_map(r, L, d + '/coverage.png'); resolution_map(r, L, d + '/resolution.png'); detail_strip(r, L, r.get('detail_at') or [(r['pilot_bbox'][0] + r['pilot_bbox'][2]) / 2, (r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2], d + '/detail.jpg')
    V = [(l.get('checks') or {}).get('verdict', 'not yet checked') for l in L]; old = before(r)
    w(f"# {r['name']}: accuracy, coverage and resolution\n\nWritten by `python3 -m scripts.imagery report --region {rid}` from the layer records; do not edit by hand.\n")
    w(f"{V.count('passed')} of {len(L)} dates passed every check. Each covers {min(l['coverage_land_km2'] for l in L):g} to {max(l['coverage_land_km2'] for l in L):g} km² of land inside the window {r['pilot_bbox']}. " + (f"Of the site's other historical layers, {', '.join(old)} reach into this window." if old else "None of the site's other historical layers reaches this window, so all of it is new.") + '\n')
    w('| Date | Typical error | 95% within | Verdict | Judged on |\n|---|---|---|---|---|')
    for l, v in zip(L, V):
        w(f"| {l['date']} | {f(said(l)['median_m'])} m | {f(said(l)['p95_m'])} m | {v} | {(l.get('checks') or {}).get('judged_on', '-')} |")
    w('\nThis is what the site tells readers (rounded up): the worst figure that any measurement below found. What was read by eye is listed further down; it is only good to about 2 m itself.\n\n![Coverage and matched windows](coverage.png)\n\nThe pale ground here and "today" in the other pictures: Esri World Imagery (Esri, Maxar, Earthstar Geographics and the GIS User Community). The old pictures: USGS, public domain.\n')
    w('## Error where the fit had not looked\n\nIn true metres, against the reference picture. The film is matched in windows of 640 m. One window in five was held back before anything was fitted or chosen; the others then took their turn at being left out. Every window counts the same. Each dot on the map above is one window, by its error when it was left out. The picture itself was made afterwards with all of them.\n')
    w('| Date | Frame | Windows (held back) | Held back: typical / RMSE | Every window in turn: typical / RMSE | 90% / 95% within | Worst point | Points left out as wrong | Windows too weak to use |\n|---|---|---|---|---|---|---|---|---|')
    for l in L:
        for a in l['alignment']:
            c, t = a['checkpoint_error'], a['every_window_in_turn']; w(f"| {l['date']} | {a['scene']} | {a['windows']} ({a['windows_held_back']}) | {f(c['median_m'])} / {f(c['rmse_m'])} m | {f(t['median_m'])} / {f(t['rmse_m'])} m | {f(t['p90_m'])} / {f(t['p95_m'])} m | {f(t['max_m'])} m | {a['dropped']} of {a['control_squares'] + a['dropped']} | {a['windows_too_weak']} |")
    w("\n### By what the film was compared with\n\nWhere old film shares too little with the reference picture it was matched with another finished date. That date's own error is then added to the figures above.\n\n| Date | Frame | Compared with | Windows | Typical | 95% within |\n|---|---|---|---|---|---|")
    for l in L:
        for a in l['alignment']:
            for n, t in a['every_window_by_reference'].items():
                w(f"| {l['date']} | {a['scene']} | {n} | {t['windows']} | {f(t['median_m'])} m | {f(t['p95_m'])} m |")
    w('\n### Where the points lie\n\n| | Urban | Suburban | Rural | Count |\n|---|---|---|---|---|')
    for n, v, k in spread(r, L):
        w(f"| {n} | " + ' | '.join(f'{x:.0f}%' for x in v) + f" | {k or '-'} |")
    w('\nUrban: at least half of the 500 m around a spot is built up today; rural: less than a tenth (ESA WorldCover 2021, CC BY 4.0).')
    w("\n## The finished pictures, checked by other routes\n\nOther windows than the fit's, and today's edition of the picture instead of the 2014 one. Nothing was left out for looking wrong.\n\n| Date | Against today's picture: windows, typical / 95% | Against a date that passed: windows, typical / 95% (its own error added) | Corners shared with the other dates (typical) | Same corner read by eye beside today's picture, the film moved by a hidden amount (typical) | Tiles |\n|---|---|---|---|---|---|")
    for l in L:
        c = l.get('checks') or {}; t = c.get('against_todays_picture') or {}; q = c.get('against_a_checked_date'); g = c.get('tiles') or {}
        eye = '; '.join(f"{'' if k == 'read_by_eye' else 'beside ' + y['reference'][-7:] + ': '}{f(y['median_m'])} m ({y['read']} of {y['pairs']} spots; {y['no_common_feature']} had nothing in common" + (f", {y['unsure']} read but unsure" if y.get('unsure') else '') + ')' for k in ('read_by_eye', 'read_by_eye_on_a_checked_date') for y in [c.get(k)] if y) or '-'
        n = '; '.join(f"{v['other'][-7:]}: {f(v.get('median_m'))} m" + (f" ({v['windows']} windows)" if v.get('windows') else '') for v in c.get('against_other_dates', [])) or '-'
        w(f"| {l['date']} | {t.get('windows', 0)}: {f(t.get('median_m'))} / {f(t.get('p95_m'))} m | " + (f"{q['reference'][-7:]}, {q['windows']}: {f(q.get('median_m'))} / {f(q.get('p95_m'))} m" if q else 'not needed') + f" | {n} | {eye} | {g.get('files', '-')} files, {g.get('unreadable', '-')} unreadable, {g.get('missing', '-')} missing |")
    far, seen = far_points(r, L, d + '/far-points.jpg'); w(f"\n### Points more than {pl.LIMIT['p95_m']:g} m off\n")
    if far:
        w('| Date | Compared with | Place (lon, lat) | Off | Matches there |\n|---|---|---|---|---|'); [w(f'| {l["date"]} | {n} | {lo:.5f}, {la:.5f} | {v:g} m | {c} |') for l, n, lo, la, v, c in far]
        w(f"\n{r.get('far_points') or '**Nobody has written down yet what these are.** Look at the pictures below and put it in the region file under `far_points`.'}\n\n![The furthest of them](far-points.jpg)")
    else:
        w('None in any of the checks above.')
    w('\n## Resolution\n\n![The same spot in every date](detail.jpg)\n\n| Date | Camera | Archive\'s own figure | Film pixel on the ground | Delivered pixel | Sharpest map zoom |\n|---|---|---|---|---|---|')
    for l in L:
        w(f"| {l['date']} | {l['camera']} | {l['stated_resolution']} | {' and '.join(f'{v:.2f} m' for v in l['film_pixel_m'])} | {l['delivered_pixel_m']:.2f} m | {l['levels'][1] + 1} |")
    e = r['reference']; w('\nA film pixel is how finely the scan samples the ground; it is not the size of the smallest thing that can be recognised, which is two to three times larger. How it changes over each frame, shown within 500 m of a matched point (the film covers the rest of the window too):\n\n![One film pixel on the ground, per frame](resolution.png)\n\n## How sure this is\n')
    w(f"- The error is relative to the picture the site shows today, not to the true position on the ground. {e.get('position') or 'How far that picture itself is off was not measured here.'}\n- The film was matched with the edition `{e['match']}`, which shows things {f(e['offset_m'][0])} m east and {f(e['offset_m'][1])} m north of today's (measured in {e['offset_windows']} windows, spread {f(max(e['offset_spread_m']))} m); this is taken out.\n- Buildings lean away from the camera, so a roof can be off where the ground beside it is right. {r.get('lean', '')}".rstrip())
    w('- Where a date has few windows (open water, ground that was rebuilt), the error there is less certain. The map above shows where they are.\n- Nothing was filled in or drawn. Ground with no film has no tile.\n')
    w('## Where each picture comes from\n\n| Date | Layer | USGS frame | Mission | Scan checksum (SHA-256) | Licence |\n|---|---|---|---|---|---|')
    for l in L:
        w(f"| {l['date']} | `{l['id']}` | {', '.join(l['scenes'])} | {l['mission']} | {', '.join('`' + v[:16] + '…`' for v in l['scan_sha256'].values())} | {l['licence']} |")
    open(d + '/README.md', 'w').write('\n'.join(o) + '\n'); print(d + '/README.md')

if __name__ == '__main__':
    main(sys.argv[1])
