"""Checks on the finished picture itself, by other routes than the one that made it:
 1. against a different edition of the reference picture (the one the map shows today), in windows laid out differently from the fit's;
 2. against this region's other dates, with a different method (SIFT corners), so neighbouring dates are known to lie on each other;
 3. the tiles: every one opens, the list of tiles matches the files, each sits where its number says, and seams between tiles do not show.
Nothing is left out of these figures for looking wrong, and every window counts the same; points on water do not count (accuracy.py). A
layer passes only on enough evidence: where old film shares too little with today's picture, it is compared with a date that did pass on
today's picture, or read by eye; where there is too little of that as well, the layer is "not judged" and is not offered on the site.
A 95% figure from less than that is only the worst point under another name (one false match on a quay rebuilt since failed a layer that
was right), so there only the typical error speaks against a layer. Every point further off than the limit is listed with its place
(far_points): somebody has to look at it, and the region file says what it was."""
import functools, glob, json, math, os
import numpy as np
from . import accuracy as acc, align, match, pipeline as pl, reference, region as reg, tiles

ENOUGH = dict(windows=8, points=50)          # less than this says nothing about a whole layer
EYE = 2.0                                    # metres: how well a corner can be read by eye in both pictures
EYES = 'read_by_eye', 'read_by_eye_on_a_checked_date'      # the film beside today's picture, or beside a date that passed on it (blind.py)

@functools.lru_cache(None)
def _picture(rid, i, v):
    p, t = f'{reg.CACHE}/work/{rid}/{i}.tif', f'{reg.ROOT}/public/maps/{i}'
    return p if os.path.exists(p) and pl.picture_sum(p) == v else tiles.join(t, f'{p[:-4]}-{v[:12]}-from-tiles.tif') if os.path.exists(t + '/index.json') else None

def picture_of(r, i):
    """A layer's finished picture on this machine: the lossless one, else one put together from its published tiles (a cloud machine makes
    one layer and has only the tiles of the others). None if there is neither."""
    return _picture(r['id'], i, json.load(open(pl.LAY.format(r['id'], i)))['picture']['sha256'])

def grey(tif, pixel):
    """A finished picture on the 1 m reference grid: (grey, mask, transform)."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import Affine
    with rasterio.open(tif) as d:
        f = max(1, round(pixel / d.transform.a)); s = (d.height // f, d.width // f)
        return d.read(1, out_shape=s, resampling=Resampling.average), d.read(2, out_shape=s, resampling=Resampling.average), d.transform * Affine.scale(f)

def _pair(a):
    import cv2
    from .film import stretch
    i, x, y, u, v, n = a
    F, M, R = align._G['check']; f, r = F[y:y + n, x:x + n], R[v:v + n, u:u + n]
    if f.shape != (n, n) or r.shape != (n, n) or (M[y:y + n, x:x + n] > 250).mean() < .5 or f.std() < 6:
        return i, []
    p, q, w = match.loftr(stretch(f), stretch(r), .3); H, ok = match.agree(p, q, 2.5)
    if H is None or ok.sum() < 12 or abs(np.linalg.det(H[:, :2]) - 1) > .15:
        return i, []
    at = p[ok].astype(int); return i, np.c_[p[ok] + (x, y), q[ok] + (u, v), cv2.blur(f, (13, 13))[at[:, 1], at[:, 0]]].tolist()

def lies_on(r, lay, name, R, Rt, workers=4, n=640):
    """Where another picture (grey R with transform Rt) and the finished layer show the same thing, and how far apart: true metres, east
    and north. The windows straddle those of the fit. far_points: [lon, lat, metres off, matches], the furthest first."""
    F, M, t = grey(picture_of(r, lay), Rt.a); k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2)
    sp = align.on_land([(x + n // 2, y + n // 2) for x, y in align.windows(r['pilot_bbox'], t, n, n)], t, n, reg.land(r)); jobs = []
    for i, (x, y) in enumerate(sp):
        u, v = ~Rt * (t * (x, y)); jobs.append((i, x, y, int(round(u)), int(round(v)), n))
    align._G['check'] = F, M, R; P = []; align._pool(_pair, jobs, workers, lambda q: P.extend([*v, q[0]] for v in q[1])); out = dict(reference=name, method='LoFTR on the finished picture, other windows than the fit', windows_tried=len(jobs)); P = np.array(P).reshape(-1, 6); P = P[acc.dry(P[:, 4])]
    a = np.stack([t.a * (P[:, 0] + .5) + t.c, t.e * (P[:, 1] + .5) + t.f], 1); b = np.stack([Rt.a * (P[:, 2] + .5) + Rt.c, Rt.e * (P[:, 3] + .5) + Rt.f], 1)
    P = np.c_[b, a, np.ones(len(a)), P[:, 5], np.zeros(len(a))]; P = P[acc.strong(P)] if len(P) else P; c = acc.cells(P, k) if len(P) else P
    if not len(c):
        return dict(out, windows=0, points=0)
    E = (c[:, 2:4] - c[:, :2]) * k; w = c[:, 5].astype(int); med = [float(np.hypot(*np.median(E[w == i], 0))) for i in sorted(set(w))]
    off = np.hypot(*E.T); far = [[*(round(float(v), 6) for v in reference.lonlat(*c[j, :2])), round(float(off[j]), 1), int(c[j, 4])] for j in np.argsort(-off) if off[j] > pl.LIMIT['p95_m']]
    return dict(out, **acc.stats(E, w), worst_window_m=round(max(med), 2), windows_over_3_m=sum(m > 3 for m in med), far_points=far)

def edition(r, lay, name, workers=4):
    R = align.Ref(reg.picture(r, name, 17)); return lies_on(r, lay, name, R.g, R.t, workers)

def date(r, lay, other, workers=4):
    g, _, t = grey(picture_of(r, other), 2 * reference.HALF / 2 ** 17 / 256); return lies_on(r, lay, other, g, t, workers)

def enough(e):
    return (e or {}).get('windows', 0) >= ENOUGH['windows'] and e.get('points', 0) >= ENOUGH['points']

def verdict(rec, lim):
    """('passed' | 'failed' | 'not judged', on what). A typical error over the limit speaks against a layer from three windows on; the 95%
    figure, and anything that speaks for a layer, needs enough evidence."""
    c = rec['checks']; t, d = c.get('against_todays_picture') or {}, c.get('against_a_checked_date'); Y = [c[k] for k in EYES if c.get(k)]; eye = math.hypot(lim['median_m'], EYE)
    if not c['tiles']['ok']:
        return 'failed', 'its tiles'
    if not pl.within(rec, lim):
        return 'failed', 'its check points'
    for e, what in ((t, "today's picture"), (d or {}, 'a checked date')):
        if e.get('windows', 0) >= 3 and (e['median_m'] > lim['median_m'] or enough(e) and e['p95_m'] > lim['p95_m']):
            return 'failed', what
    if any(y['read'] >= 4 and y['median_m'] > eye for y in Y):
        return 'failed', 'reading by eye'
    if enough(t):
        return 'passed', "today's picture"
    if enough(d):
        return 'passed', f"{d['reference']}, which passed on today's picture"
    if any(y['read'] >= ENOUGH['windows'] for y in Y):
        return 'passed', 'reading by eye'
    return 'not judged', f"only {t.get('windows', 0)} windows in common with today's picture"

def settle(rec, lim):
    """Verdict, and the error readers are told: the worst that any route found, figure by figure."""
    c = rec['checks']; c['verdict'], c['judged_on'] = verdict(rec, lim); c['passed'] = c['verdict'] == 'passed'; c['limits'] = lim
    seen = [e for e in (c.get('against_todays_picture'), c.get('against_a_checked_date')) if e and e.get('windows', 0) >= 3]
    c['error_for_readers'] = dict(median_m=max([rec['stated_error']['median_m']] + [e['median_m'] for e in seen]), p95_m=max([rec['stated_error']['p95_m']] + [e['p95_m'] for e in seen if enough(e)]))
    c['confidence'] = 'low' if not c['passed'] else 'high' if c['judged_on'] == "today's picture" and rec['stated_error']['p95_m'] <= 4 else 'medium'; return c

def _corners(a):
    """One window of two finished pictures: corners both show, as (x, y) steps in pixels and the brightness around each."""
    import cv2
    x, y, u, v, n = a; Fa, Ma, Fb, Mb = align._G['two']; p, q = Fa[y:y + n, x:x + n], Fb[max(0, v):v + n, max(0, u):u + n]
    if q.shape != p.shape or min((Ma[y:y + n, x:x + n] > 250).mean(), (Mb[max(0, v):v + n, max(0, u):u + n] > 250).mean()) < .5:
        return x, []
    s, eq = cv2.SIFT_create(6000, contrastThreshold=.02), cv2.createCLAHE(3, (8, 8)); (kp, dp), (kq, dq) = s.detectAndCompute(eq.apply(p), None), s.detectAndCompute(eq.apply(q), None)
    if dp is None or dq is None or min(len(kp), len(kq)) < 50:
        return x, []
    m = [g[0] for g in cv2.BFMatcher().knnMatch(dp, dq, k=2) if len(g) == 2 and g[0].distance < .75 * g[1].distance]
    if len(m) < 12:
        return x, []
    P = np.array([kp[g.queryIdx].pt for g in m]); Q = np.array([kq[g.trainIdx].pt for g in m]); H, ok = match.agree(P, Q, 3)
    if H is None or ok.sum() < 12 or abs(np.linalg.det(H[:, :2]) - 1) > .1:
        return x, []
    at = P[ok].astype(int); return x, np.c_[Q[ok] - P[ok], cv2.blur(p, (13, 13))[at[:, 1], at[:, 0]]].tolist()

def between(r, a, b, workers=4, size=900, step=700):
    """Two dates of one region compared with SIFT corners: where b shows things compared with a (true metres, east and north)."""
    px = 2 * reference.HALF / 2 ** 17 / 256; (Fa, Ma, ta), (Fb, Mb, tb) = [grey(picture_of(r, x), px) for x in (a, b)]; k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2)
    ox, oy = (int(round(v)) for v in ~tb * (ta.c, ta.f)); align._G['two'] = Fa, Ma, Fb, Mb; D = []
    align._pool(_corners, [(x, y, x + ox, y + oy, size) for y in range(0, Fa.shape[0] - size, step) for x in range(0, Fa.shape[1] - size, step)], workers, lambda q: q[1] and D.append(np.array(q[1])))
    w = np.repeat(np.arange(len(D)), [len(d) for d in D]); D = np.vstack(D) if D else np.zeros((0, 3)); on = acc.dry(D[:, 2]); D, w = D[on, :2] * (1, -1) * px * k, w[on]
    if not len(D):
        return dict(other=b, points=0, windows=0, note='too few corners in common')
    return dict(other=b, method='SIFT corners', **acc.stats(D, w))

def tiles_ok(r, lay):
    import cv2, rasterio
    from rasterio.windows import Window
    d = f'{reg.ROOT}/public/maps/{lay}'; idx = json.load(open(d + '/index.json')); want = {f'{z}/{x}/{y}' for z, c in idx.items() for x, R in c.items() for a, b in R for y in range(a, b + 1)}; have = {os.path.relpath(p, d)[:-5] for p in glob.glob(d + '/*/*/*.webp')}
    bad, psnr, jump, inner = [], [], [], []; top = max(map(int, idx)); cache = {}
    with rasterio.open(f'{reg.CACHE}/work/{r["id"]}/{lay}.tif') as t:
        x0 = round((t.transform.c + reference.HALF) / (t.transform.a * 512)); y0 = round((reference.HALF - t.transform.f) / (t.transform.a * 512))
        for n in sorted(have):
            im = cv2.imread(f'{d}/{n}.webp', cv2.IMREAD_UNCHANGED)
            if im is None or im.shape[:2] != (512, 512):
                bad.append(n); continue
            z, x, y = map(int, n.split('/'))
            if z == top:
                cache[(x, y)] = im[:, :, 0].astype(np.float32) if im.shape[2] == 3 else None
                g, a = t.read(window=Window((x - x0) * 512, (y - y0) * 512, 512, 512)); ok = a == 255
                if ok.any():
                    psnr.append(10 * math.log10(255 ** 2 / max(1e-6, float(((im[:, :, 0].astype(float) - g)[ok] ** 2).mean()))))
    for (x, y), a in cache.items():
        b = cache.get((x + 1, y))
        if a is not None and b is not None:
            jump.append(np.abs(a[:, -1] - b[:, 0]).mean()); inner.append((np.abs(a[:, -2] - a[:, -1]).mean() + np.abs(b[:, 1] - b[:, 0]).mean()) / 2)
    return dict(files=len(have), listed=len(want), missing=len(want - have), extra=len(have - want), unreadable=len(bad), psnr_db=round(float(np.median(psnr)), 1), psnr_worst_db=round(float(min(psnr)), 1),
                edge_step=round(float(np.mean(jump)), 2), inner_step=round(float(np.mean(inner)), 2), ok=not bad and want == have and min(psnr) > 24)

def run(r, only=None, workers=4, say=print, force=False):
    """Checks every layer (or those named). Returns {layer: its checks}, from the record if nothing has changed since they were made; with force all is measured again."""
    lim = pl.limits(r); man = pl.Manifest(r['id']); site = r['reference']['site']; load = lambda i: json.load(open(pl.LAY.format(r['id'], i)))
    ids = sorted((l['id'] for l in r['layers'] if os.path.exists(pl.LAY.format(r['id'], l['id']))), key=lambda i: load(i)['date'], reverse=True)      # newest first: older film may need a newer date as its witness
    sha = {j: load(j)['picture']['sha256'] for j in ids}; here = [j for j in ids if picture_of(r, j)]; now = set()      # now: checked in this run
    def kept(j):
        """Checks made on this very picture by the present rules; others are not taken over."""
        c = {} if force and j not in now and (not only or j in only) else load(j).get('checks') or {}; return c if c.get('picture_sha256') == sha[j] and c.get('version') == pl.VERSION else {}
    def known(i, j):
        """This pair as measured before on these very pictures, from either side."""
        for x, y, turn in ((i, j, 1), (j, i, -1)):
            if force and x not in now:
                continue
            for q in kept(x).get('against_other_dates', []):
                if q['other'] == y and q.get('other_sha256') == sha[y]:
                    return dict(q, other=j, other_sha256=sha[j], **{b: turn * q[b] + 0.0 for b in ('bias_east_m', 'bias_north_m') if b in q})
    def witness(i, e):
        """Too little in common with today's picture: the nearest dates that passed on it stand in, until one shares enough."""
        best = None; year = lambda j: int(j[-7:-3])
        for j in sorted((j for j in here if j != i and kept(j).get('passed') and kept(j)['judged_on'] == "today's picture"), key=lambda j: abs(year(j) - year(i))):
            q = dict(date(r, i, j, workers), other_sha256=sha[j]); own = load(j)['checks']['against_todays_picture']
            for f in ('median_m', 'p95_m', 'rmse_m'):        # its own distance from today's picture belongs to the sum
                if f in q:
                    q[f + '_alone'], q[f] = q[f], round(math.hypot(q[f], own[f]), 2)
            best = q if best is None or q['windows'] > best['windows'] else best
            if enough(q):
                break
        return best
    for i in ids:
        if only and i not in only:
            continue
        if not (picture_of(r, i) or '').endswith(f'{i}.tif'):
            say(i, 'its lossless picture is not on this machine; its checks stay as they are'); continue
        def check():
            rec = load(i); old = kept(i); e = old['against_todays_picture'] if (old.get('against_todays_picture') or {}).get('reference') == site else edition(r, i, site, workers)
            near = [known(i, j) or dict(between(r, i, j, workers), other_sha256=sha[j]) for j in here if j != i]; c = dict(version=pl.VERSION, picture_sha256=sha[i], against_todays_picture=e, against_other_dates=near, tiles=tiles_ok(r, i))
            if not enough(e):
                c['against_a_checked_date'] = witness(i, e)
            for q in EYES:                                   # what somebody read stays, as long as it was read on these very pictures
                y = (rec.get('checks') or {}).get(q)
                if y and y['picture_sha256'] == sha[i] and y.get('other_sha256') in (None, sha.get(y.get('reference'))):
                    c[q] = y
            rec['checks'] = c; settle(rec, lim); reg.write_json(pl.LAY.format(r['id'], i), rec); now.add(i); f = lambda q: {k: v for k, v in (q or {}).items() if k not in ('method', 'other_sha256', 'reference')}
            say(i, c['verdict'].upper(), 'on', c['judged_on']); say("   against today's picture", f(e)); c.get('against_a_checked_date') and say('   against', c['against_a_checked_date']['reference'], f(c['against_a_checked_date']))
            [say('   corners shared with', q['other'], {k: q.get(k) for k in ('points', 'windows', 'median_m', 'p95_m', 'bias_east_m', 'bias_north_m')}) for q in near]; say('   tiles', c['tiles'])
            return dict(passed=c['passed'], verdict=c['verdict'], confidence=c['confidence'])
        man.run(f'validate:{i}', [sha[i], sorted([j, sha[j]] for j in here), site, lim, ENOUGH], [pl.LAY.format(r['id'], i)], check, force, layer=i, depends=[f'tiles:{i}'])
    return {i: load(i).get('checks') or dict(passed=False, verdict='not judged') for i in ids if not only or i in only}
