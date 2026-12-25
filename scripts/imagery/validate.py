"""Checks on the finished picture itself, by other routes than the one that made it:
 1. against a different edition of the reference picture (the one the map shows today), with windows laid out differently;
 2. against this region's other dates, with a different method (SIFT corners), so neighbouring dates are known to lie on each other;
 3. the tiles: every one opens, the list of tiles matches the files, each sits where its number says, and seams between tiles do not show."""
import glob, json, math, os
import numpy as np
from . import accuracy as acc, align, match, pipeline as pl, reference, region as reg

def grey(tif, pixel):
    """A finished picture on the 1 m reference grid: (grey, mask, transform)."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import Affine
    with rasterio.open(tif) as d:
        f = max(1, round(pixel / d.transform.a)); s = (d.height // f, d.width // f)
        return d.read(1, out_shape=s, resampling=Resampling.average), d.read(2, out_shape=s, resampling=Resampling.average), d.transform * Affine.scale(f)

def _pair(a):
    i, x, y, u, v, n = a; from .film import stretch
    F, M, R = align._G['check']; f, r = F[y:y + n, x:x + n], R[v:v + n, u:u + n]
    if f.shape != (n, n) or r.shape != (n, n) or (M[y:y + n, x:x + n] > 250).mean() < .5 or f.std() < 6:
        return i, []
    p, q, w = match.loftr(stretch(f), stretch(r), .3); H, ok = match.agree(p, q, 2.5)
    if H is None or ok.sum() < 12 or abs(np.linalg.det(H[:, :2]) - 1) > .15:
        return i, []
    return i, np.c_[p[ok] + (x, y), q[ok] + (u, v)].tolist()

def edition(r, lay, name, workers=4, n=640, every=2, say=print):
    """Where today's picture and the finished layer show the same thing, and how far apart (true metres, east and north)."""
    R = align.Ref(reg.picture(r, name, 17)); F, M, t = grey(f'{reg.CACHE}/work/{r["id"]}/{lay}.tif', R.t.a); k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2)
    sp = align.on_land([(x + n // 2, y + n // 2) for x, y in align.windows(r['pilot_bbox'], t, n, n)], t, n, reg.land(r)); sp = [s for i, s in enumerate(sp) if i % every == 0]; jobs = []
    for i, (x, y) in enumerate(sp):
        u, v = ~R.t * (t * (x, y)); jobs.append((i, x, y, int(round(u)), int(round(v)), n))
    align._G['check'] = F, M, R.g; P = []; align._pool(_pair, jobs, workers, lambda q: P.extend(q[1])); P = np.array(P)
    if len(P) < 50:
        return dict(reference=name, windows=len(jobs), points=int(len(P)), note='too few matches to judge')
    a = np.stack([t.a * (P[:, 0] + .5) + t.c, t.e * (P[:, 1] + .5) + t.f], 1); b = np.stack([R.t.a * (P[:, 2] + .5) + R.t.c, R.t.e * (P[:, 3] + .5) + R.t.f], 1)
    c = acc.cells(np.c_[b, a, np.ones(len(a))], k); c = c[acc.neighbours_agree(c, k)]; E = (c[:, 2:4] - c[:, :2]) * k; B = acc.blocks(c[:, :2], k); u, inv = np.unique(B, axis=0, return_inverse=True)
    med = np.array([np.hypot(*np.median(E[inv.ravel() == i], 0)) for i in range(len(u)) if (inv.ravel() == i).sum() >= 4]); st = acc.stats(E)
    return dict(reference=name, method='LoFTR on the finished picture, other windows than the fit', windows=len(jobs), **st, blocks_800m=len(med), worst_block_m=round(float(med.max()), 2) if len(med) else None)

def between(r, a, b, size=900, step=700):
    """Two dates of one region compared with SIFT corners."""
    import cv2
    A, B = [pl.reg.CACHE + f'/work/{r["id"]}/{x}.tif' for x in (a, b)]; px = 2 * reference.HALF / 2 ** 17 / 256; Fa, Ma, ta = grey(A, px); Fb, Mb, tb = grey(B, px); k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2)
    ox, oy = (int(round(v)) for v in ~tb * (ta.c, ta.f)); D = []; s = cv2.SIFT_create(6000, contrastThreshold=.02); used = 0; eq = cv2.createCLAHE(3, (8, 8))
    for y in range(0, Fa.shape[0] - size, step):
        for x in range(0, Fa.shape[1] - size, step):
            u, v = x + ox, y + oy; p, q = Fa[y:y + size, x:x + size], Fb[max(0, v):v + size, max(0, u):u + size]
            if q.shape != p.shape or min((Ma[y:y + size, x:x + size] > 250).mean(), (Mb[max(0, v):v + size, max(0, u):u + size] > 250).mean()) < .5:
                continue
            (kp, dp), (kq, dq) = s.detectAndCompute(eq.apply(p), None), s.detectAndCompute(eq.apply(q), None)
            if dp is None or dq is None or min(len(kp), len(kq)) < 50:
                continue
            m = [g[0] for g in cv2.BFMatcher().knnMatch(dp, dq, k=2) if len(g) == 2 and g[0].distance < .75 * g[1].distance]
            if len(m) < 12:
                continue
            P = np.array([kp[g.queryIdx].pt for g in m]); Q = np.array([kq[g.trainIdx].pt for g in m]); H, ok = match.agree(P, Q, 3)
            if H is None or ok.sum() < 12 or abs(np.linalg.det(H[:, :2]) - 1) > .1:
                continue
            used += 1; D.append((Q[ok] - P[ok]) * (1, -1) * px * k)
    if not D:
        return dict(other=b, points=0, note='too few corners in common')
    return dict(other=b, method='SIFT corners', windows=used, **acc.stats(np.vstack(D)))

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

def run(r, only=None, workers=4, say=print):
    man = pl.Manifest(r['id']); ids = [l['id'] for l in r['layers'] if os.path.exists(pl.LAY.format(r['id'], l['id']))]; res = {}
    for i in ids:
        if only and i not in only:
            continue
        def check():
            rec = json.load(open(pl.LAY.format(r['id'], i))); t = tiles_ok(r, i); e = edition(r, i, r['reference']['site'], workers, say=say)
            near = [between(r, i, j) for j in ids if j != i and os.path.exists(f'{reg.CACHE}/work/{r["id"]}/{j}.tif')]; c = dict(picture_sha256=rec['picture']['sha256'], against_todays_picture=e, against_other_dates=near, tiles=t, checkpoint_median_m=max(a['checkpoint_error']['median_m'] for a in rec['alignment']), checkpoint_p95_m=max(a['checkpoint_error']['p95_m'] for a in rec['alignment']))
            c['passed'] = bool(t['ok'] and c['checkpoint_median_m'] <= pl.LIMIT['median_m'] and c['checkpoint_p95_m'] <= pl.LIMIT['p95_m'] and e.get('median_m', 99) <= pl.LIMIT['median_m'] + 1.5)
            old = rec.get('checks') or {}; rec['checks'] = {**{k: v for k, v in old.items() if k == 'read_by_eye' and old.get('picture_sha256') == c['picture_sha256']}, **c}; reg.write_json(pl.LAY.format(r['id'], i), rec); res[i] = c; say(i, 'PASS' if c['passed'] else 'FAIL', json.dumps(dict(e, **{'tiles': t})))
            [say('   against', q['other'], {k: q.get(k) for k in ('points', 'median_m', 'p95_m', 'bias_east_m', 'bias_north_m')}) for q in near]
            return dict(passed=c['passed'], confidence='high' if c['passed'] and c['checkpoint_p95_m'] <= 3 else 'medium' if c['passed'] else 'low')
        rec = json.load(open(pl.LAY.format(r['id'], i)))
        man.run(f'validate:{i}', [rec['picture']['sha256'], sorted(j for j in ids if os.path.exists(f'{reg.CACHE}/work/{r["id"]}/{j}.tif')), r['reference']['site']], [pl.LAY.format(r['id'], i)], check, layer=i, depends=[f'tiles:{i}'])
    return res
