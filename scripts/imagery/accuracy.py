"""Choosing the map from ground to film, and measuring how wrong it is on ground it never saw.

Shared standards (every region, every frame):
 - Ground coordinates are web-map metres (EPSG:3857) as in the reference picture; every error is reported in true ground metres.
 - Matches are reduced to one control point per 100 m square (the median of at least 3), so dense areas do not outvote thin ones.
 - A control point that disagrees with its neighbours within 600 m by more than 3 m and 4 spreads is dropped. One with fewer than four
   neighbours is kept only if at least 6 matches back it: a lone handful of matches is not evidence. The same rule is applied to every
   point before control points and checkpoints are parted, and the number dropped is reported.
 - One 800 m block in five is set aside before anything is fitted. Those blocks are the checkpoints; they never enter the fit.
 - The kind of map (plane, curved, curved with terrain height, plus a smooth local correction) is chosen by leaving out one fold of the
   other blocks at a time. The simplest map within 3% of the best is taken."""
import math
import numpy as np
from .align import scale_at
from . import reference

CELL, BLOCK, K_TPS = 100.0, 800.0, (None, 3e-3, 3e-2, 3e-1)

def cells(P, k, size=CELL, least=3):
    """Rows [ground x, y, film x, y, number] - medians per square of ground, taken around a smooth map so position spread does not matter."""
    from .align import Poly
    m = Poly(2).fit(P[:, :2], P[:, 2:4]); d = P[:, 2:4] - m(P[:, :2])
    key = np.floor(P[:, :2] * k / size).astype(int); u, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); out = []
    for i in range(len(u)):
        j = inv == i
        if j.sum() >= least:
            g = P[j, :2].mean(0); out.append([*g, *(m(g[None])[0] + np.median(d[j], 0)), int(j.sum())])
    return np.array(out)

def neighbours_agree(C, k, radius=600.0, least=3.0):
    """True for points whose misfit from a smooth map is like their neighbours' (in film pixels scaled by the picture's own size)."""
    from .align import Poly
    from scipy.spatial import cKDTree
    m = Poly(2).fit(C[:, :2], C[:, 2:4]); d = C[:, 2:4] - m(C[:, :2]); g = 1 / film_scale(m, C[:, :2], k); d = d * g
    t = cKDTree(C[:, :2] * k); ok = np.ones(len(C), bool)
    for i, n in enumerate(t.query_ball_point(C[:, :2] * k, radius)):
        n = [j for j in n if j != i]
        if len(n) < 4:
            ok[i] = C[i, 4] >= 6; continue
        q = np.median(d[n], 0); s = 1.48 * np.median(np.abs(d[n] - q)); ok[i] = np.hypot(*(d[i] - q)) <= max(least, 4 * s)
    return ok

def film_scale(m, g, k):
    """Film pixels per true ground metre near the middle of g."""
    c = np.median(g, 0); e = m(np.array([c, c + (1, 0), c + (0, 1)])); J = np.stack([e[1] - e[0], e[2] - e[0]], 1) / k
    return math.sqrt(abs(np.linalg.det(J)))

class Terrain:
    """Heights from a DEM GeoTIFF, smoothed over about 90 m so single buildings in it do not count."""
    def __init__(self, paths, bbox):
        import cv2, rasterio
        from rasterio.merge import merge
        with_ds = [rasterio.open(p) for p in paths]
        a, self.t = merge(with_ds, bounds=(bbox[0] - .02, bbox[1] - .02, bbox[2] + .02, bbox[3] + .02))
        [d.close() for d in with_ds]; self.a = cv2.GaussianBlur(a[0].astype(np.float32), (0, 0), 1.5)
    def __call__(self, g):
        import cv2
        lon = np.degrees(g[:, 0] / reference.R); lat = np.degrees(np.arctan(np.sinh(g[:, 1] / reference.R)))
        x, y = ~self.t * (lon, lat)
        return np.concatenate([cv2.remap(self.a, (x[i:i + 30000] - .5).astype(np.float32)[None], (y[i:i + 30000] - .5).astype(np.float32)[None], cv2.INTER_LINEAR)[0] for i in range(0, len(x), 30000)])

class Map:
    """Ground -> film: polynomial of given order, optionally with terrain height terms, optionally with a smoothed thin-plate correction."""
    def __init__(self, order, terrain=None, smooth=None):
        self.order, self.terrain, self.smooth = order, terrain, smooth
    name = property(lambda s: f'polynomial {s.order}' + (' + terrain' if s.terrain else '') + (f' + thin plate (smoothing {s.smooth:g})' if s.smooth else ''))
    def _t(self, g):
        q = (g - self.c) / self.s; T = [q[:, 0] ** i * q[:, 1] ** j for i in range(self.order + 1) for j in range(self.order + 1 - i)]
        if self.terrain:
            h = (self.terrain(g) - self.h0) / 10; T += [h, h * q[:, 0], h * q[:, 1]]
        return np.stack(T, 1)
    def fit(self, g, f):
        from scipy.interpolate import RBFInterpolator
        self.c, self.s = g.mean(0), g.std(0); self.h0 = float(np.median(self.terrain(g))) if self.terrain else 0; w = np.ones(len(g)); T = self._t(g)
        for _ in range(8):
            r = np.sqrt(w)[:, None]; self.k = np.linalg.lstsq(T * r, f * r, rcond=None)[0]
            e = np.hypot(*(T @ self.k - f).T); d = 1.48 * np.median(e) + 1e-6; w = np.where(e < 1.5 * d, 1, 1.5 * d / np.maximum(e, 1e-9)) * (e < 6 * d)
        self.rbf = RBFInterpolator((g - self.c) / self.s, f - T @ self.k, kernel='thin_plate_spline', smoothing=self.smooth * len(g)) if self.smooth else None
        return self
    def __call__(self, g):
        g = np.asarray(g, float).reshape(-1, 2); o = self._t(g) @ self.k
        return o + self.rbf((g - self.c) / self.s) if self.rbf is not None else o

def ground_error(m, g, f, k):
    """East and north error in true metres: where the finished picture would put each film point, minus where it really is."""
    e = f - m(g); a, b = m(g + (1, 0)) - m(g), m(g + (0, 1)) - m(g); det = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]
    return np.stack([(b[:, 1] * e[:, 0] - b[:, 0] * e[:, 1]) / det, (-a[:, 1] * e[:, 0] + a[:, 0] * e[:, 1]) / det], 1) * k

def stats(E):
    r = np.hypot(*E.T)
    return dict(points=len(r), rmse_m=round(float(np.sqrt((r ** 2).mean())), 2), median_m=round(float(np.median(r)), 2), p90_m=round(float(np.percentile(r, 90)), 2),
                p95_m=round(float(np.percentile(r, 95)), 2), max_m=round(float(r.max()), 2), bias_east_m=round(float(np.median(E[:, 0])), 2), bias_north_m=round(float(np.median(E[:, 1])), 2))

def blocks(g, k, size=BLOCK):
    return np.floor(g * k / size).astype(int)

def held_back(b):
    """One block in five, evenly spread (a knight's-move pattern)."""
    return (b[:, 0] + 2 * b[:, 1]) % 5 == 0

def choose(C, k, terrain=None, folds=5, say=print):
    """Cross-validated comparison. Returns (table rows, chosen (order, uses terrain, smoothing))."""
    b = blocks(C[:, :2], k); fold = (3 * b[:, 0] + b[:, 1] * 7 + (b[:, 0] * b[:, 1]) % 3) % folds; rows = []
    for order in (1, 2, 3):
        for h in ((None, terrain) if terrain else (None,)):
            for s in K_TPS:
                if s and order != 2:
                    continue
                E = np.vstack([ground_error(Map(order, h, s).fit(C[fold != q, :2], C[fold != q, 2:4]), C[fold == q, :2], C[fold == q, 2:4], k) for q in range(folds) if (fold == q).any()])
                rows.append((dict(order=order, terrain=bool(h), smooth=s), stats(E)))
    best = min(r[1]['rmse_m'] for r in rows)
    cost = lambda r: (r['smooth'] is not None, r['order'] + (1 if r['terrain'] else 0), -(r['smooth'] or 0))
    pick = sorted((r for r in rows if r[1]['rmse_m'] <= 1.03 * best), key=lambda r: cost(r[0]))[0]
    for r in rows:
        say(('-> ' if r is pick else '   ') + f"order {r[0]['order']} {'terrain' if r[0]['terrain'] else '       '} smooth {r[0]['smooth'] or '-'}: rmse {r[1]['rmse_m']} median {r[1]['median_m']} p95 {r[1]['p95_m']}")
    return rows, pick[0]
