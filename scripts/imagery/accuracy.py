"""Choosing the map from ground to film, and measuring how wrong it is on ground it never saw.

Shared standards (every region, every frame):
 - Ground coordinates are web-map metres (EPSG:3857) as in the reference picture; every error is reported in true ground metres.
 - Evidence comes in windows of 640 m. A window counts only if at least 30 matches in it agree on one local map. (On the first four frames
   windows with fewer were more than 6 m out one time in six; of 259 with more, one was.)
 - Points on water do not count, neither for fitting nor for checking. Old film often shows the sea floor through calm water, and what
   lies deep shifts when it is seen at a slant (10 m in Benghazi's harbour, the same way at five places). Water is told by the film
   itself, not by today's map, which has quays that were not there yet: a place whose surroundings (13 m) are darker than 0.3 of the
   middle brightness of all matched places. On the first five frames that takes in at least nine tenths of the open sea and 1 to 4% of
   the land, mostly deep shadow. How far off a point is plays no part in it.
 - Matches are reduced to one point per 100 m square, window and reference (the median of at least 3), so dense areas do not outvote thin ones.
 - One window in five is held back whole before anything is fitted. Its points are the checkpoints: never fitted, never used to choose
   the map, never compared with control points, and never left out for looking wrong.
 - A control point that disagrees with its neighbours (control points only, within 600 m) by more than 3 m and 4 spreads is dropped, and
   counted. One with fewer than four neighbours is kept only if at least 6 matches back it.
 - The kind of map is chosen on the control windows alone, leaving out one fold of windows at a time: plane, curved, curved with ground
   height; with a smooth local correction; for strip cameras, which expose line by line as the satellite moves, with a smooth shift
   along the strip. A map without extras is taken if one comes within 3% of the best; otherwise the best one.
 - Every figure gives each window the same weight, so one well matched quarter cannot speak for the whole area.
 - The other four fifths then take their turn at being held back, so every window has an error from a map that never saw it. The error
   stated to readers: typical error and RMSE are the worse of the two (held back for good, every window in turn); the 95% figure needs
   more windows than one fifth has, so it is taken from all of them in turn. Where a window was matched with another old picture
   instead of the main reference, that picture's own error is added.
 - Only after that is the map fitted once more, with every window, for the picture itself: ground known to be out of place in the test
   is not left so. The finished picture is then checked again in windows and against a picture that no fit ever used (validate.py)."""
import math
import numpy as np
from .align import scale_at
from . import reference

CELL, NEED, WET, K_TPS, K_LINE = 100.0, 30, .3, (None, 3e-4, 1e-3, 3e-3, 3e-2, 3e-1), (1e-5, 1e-4, 1e-3, 1e-2)

def dry(grey):
    """Which matched places are not water, by the film's brightness around each of them."""
    grey = np.asarray(grey, float); return grey >= WET * np.median(grey) if len(grey) else np.zeros(0, bool)

def strong(P, need=NEED):
    """Rows of windows (per reference) in which at least `need` matches agree."""
    _, inv, n = np.unique(P[:, 5:7].astype(int), axis=0, return_inverse=True, return_counts=True); return n[inv.ravel()] >= need

def cells(P, k, size=CELL, least=3):
    """Rows [ground x, y, film x, y, number, window, reference] - medians per square of ground, window and reference, taken around a
    smooth map so position spread does not matter. P: rows [ground x, y, film x, y, confidence, window, reference]."""
    from .align import Poly
    m = Poly(2).fit(P[:, :2], P[:, 2:4]); d = P[:, 2:4] - m(P[:, :2]); key = np.c_[P[:, 5:7].astype(int), np.floor(P[:, :2] * k / size).astype(int)]
    u, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); out = []
    for i in range(len(u)):
        j = inv == i
        if j.sum() >= least:
            g = P[j, :2].mean(0); out.append([*g, *(m(g[None])[0] + np.median(d[j], 0)), int(j.sum()), *u[i, :2]])
    return np.array(out).reshape(-1, 7)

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
    """Ground -> film: polynomial of given order, optionally with terrain height terms, a shift that changes smoothly along the film strip
    (along: its smoothing), and a smoothed thin-plate correction (smooth)."""
    def __init__(self, order, terrain=None, smooth=None, along=None):
        self.order, self.terrain, self.smooth, self.along = order, terrain, smooth, along
    name = property(lambda s: f'polynomial {s.order}' + (' + terrain' if s.terrain else '') + (f' + shift along the strip (smoothing {s.along:g})' if s.along else '') + (f' + thin plate (smoothing {s.smooth:g})' if s.smooth else ''))
    def _t(self, g):
        q = (g - self.c) / self.s; T = [q[:, 0] ** i * q[:, 1] ** j for i in range(self.order + 1) for j in range(self.order + 1 - i)]
        if self.terrain:
            h = (self.terrain(g) - self.h0) / 10; T += [h, h * q[:, 0], h * q[:, 1]]
        return np.stack(T, 1)
    def fit(self, g, f):
        from scipy.interpolate import RBFInterpolator
        self.c, self.s = g.mean(0), g.std(0); self.h0 = float(np.median(self.terrain(g))) if self.terrain else 0; T = self._t(g); self.line = None; slow = np.zeros_like(f)
        for _ in range(6 if self.along else 1):               # polynomial and shift along the strip in turn, until they settle
            w = np.ones(len(g))
            for _ in range(8):
                r = np.sqrt(w)[:, None]; self.k = np.linalg.lstsq(T * r, (f - slow) * r, rcond=None)[0]
                e = np.hypot(*(T @ self.k + slow - f).T); d = 1.48 * np.median(e) + 1e-6; w = np.where(e < 1.5 * d, 1, 1.5 * d / np.maximum(e, 1e-9)) * (e < 6 * d)
            if self.along:
                b = T @ self.k; ok = w > 0; self.t0, self.ts = float(b[:, 0].mean()), float(b[:, 0].std()); t = (b[ok, 0] - self.t0) / self.ts; o = np.argsort(t)
                self.line = RBFInterpolator((t[o] + np.arange(len(o)) * 1e-9)[:, None], (f - b)[ok][o], kernel='cubic', degree=1, smoothing=self.along * len(o)); slow = self.line((b[:, :1] - self.t0) / self.ts)
        self.rbf = RBFInterpolator((g - self.c) / self.s, f - T @ self.k - slow, kernel='thin_plate_spline', smoothing=self.smooth * len(g)) if self.smooth else None
        return self
    def __call__(self, g):
        g = np.asarray(g, float).reshape(-1, 2); o = self._t(g) @ self.k
        if self.line is not None:
            o = o + self.line((o[:, :1] - self.t0) / self.ts)
        return o + self.rbf((g - self.c) / self.s) if self.rbf is not None else o

def ground_error(m, g, f, k):
    """East and north error in true metres: where the finished picture would put each film point, minus where it really is."""
    e = f - m(g); a, b = m(g + (1, 0)) - m(g), m(g + (0, 1)) - m(g); det = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]
    return np.stack([(b[:, 1] * e[:, 0] - b[:, 0] * e[:, 1]) / det, (-a[:, 1] * e[:, 0] + a[:, 0] * e[:, 1]) / det], 1) * k

def stats(E, w=None):
    """Error figures in metres. w: window numbers; every window then counts the same, however many points it has."""
    r = np.hypot(*E.T); u, inv, n = np.unique(np.arange(len(r)) if w is None else w, return_inverse=True, return_counts=True); v = 1 / n[inv.ravel()] / len(u)
    def q(a, p):
        o = np.argsort(a); return round(float(a[o][min(len(a) - 1, np.searchsorted(np.cumsum(v[o]), p - 1e-9))]), 2)
    return dict(points=len(r), **({} if w is None else dict(windows=len(u))), rmse_m=round(float(np.sqrt((v * r ** 2).sum())), 2), median_m=q(r, .5), p90_m=q(r, .9), p95_m=q(r, .95), max_m=round(float(r.max()), 2),
                bias_east_m=q(E[:, 0], .5), bias_north_m=q(E[:, 1], .5))

def pattern(spots):
    """Five evenly spread sets of windows (a knight's-move pattern) from their column and row; set 0 is held back for good."""
    s = np.asarray(spots); return (s[:, 0] + 2 * s[:, 1]) % 5

def choose(C, k, spots, terrain=None, strip=False, folds=5, say=print):
    """Cross-validated comparison on control points only. spots: column and row of every window. Returns (table rows, chosen settings)."""
    w = C[:, 5].astype(int); c, r = np.asarray(spots)[w].T; fold = (3 * c + 7 * r + (c * r) % 3) % folds; rows = []
    for order in (1, 2, 3):
        for h in ((None, terrain) if terrain else (None,)):
            for s, a in [(None, None)] + ([(q, None) for q in K_TPS[1:]] if order == 2 else []) + ([(None, q) for q in K_LINE] if strip and order < 3 else []):
                E = np.zeros((len(C), 2))
                for q in range(folds):
                    o = fold == q
                    if o.any():
                        E[o] = ground_error(Map(order, h, s, a).fit(C[~o, :2], C[~o, 2:4]), C[o, :2], C[o, 2:4], k)
                rows.append((dict(order=order, terrain=bool(h), smooth=s, along=a), stats(E, w)))
    best = min(r[1]['rmse_m'] for r in rows); extra = lambda r: r[0]['smooth'] or r[0]['along']
    plain = [r for r in rows if not extra(r) and r[1]['rmse_m'] <= 1.03 * best]
    pick = min(plain, key=lambda r: r[0]['order'] + r[0]['terrain']) if plain else min(rows, key=lambda r: (r[1]['rmse_m'], -(extra(r) or 0)))
    for r in rows:
        q = r[0]; say(('-> ' if r is pick else '   ') + f"order {q['order']} {'terrain' if q['terrain'] else '       '} {'plate %g' % q['smooth'] if q['smooth'] else 'strip %g' % q['along'] if q['along'] else '-':12s}: rmse {r[1]['rmse_m']} median {r[1]['median_m']} p95 {r[1]['p95_m']}")
    return rows, pick[0]

def judge(C, k, spots, pick, terrain, names, own):
    """Measure the chosen kind of map, then fit it with everything. own(name): the stated error of another old picture used as reference
    (its median, 95% and RMSE); the two errors are independent, so each figure is joined with its like as a root of squares.
    Returns (map for the picture, set of every point - 0 is the one held back -, points used, error of every point from a map that never
    saw its window, what is left of it in the picture's map, figures)."""
    w, ref = C[:, 5].astype(int), C[:, 6].astype(int); set_ = pattern(np.asarray(spots)[w]); Q = ('median_m', 'p95_m', 'rmse_m'); more = [dict.fromkeys(Q, 0.0) if j == 0 or not (ref == j).any() else own(n) for j, n in enumerate(names)]
    def fit(out):
        i = np.nonzero(~out)[0]; ok = neighbours_agree(C[i], k); return Map(pick['order'], terrain if pick['terrain'] else None, pick['smooth'], pick['along']).fit(C[i[ok], :2], C[i[ok], 2:4]), i[ok]
    T = np.zeros((len(C), 2))
    for q in range(5):
        o = set_ == q
        if o.any():
            T[o] = ground_error(fit(o)[0], C[o, :2], C[o, 2:4], k)
    held = set_ == 0; all_ = np.ones(len(C), bool); m, i = fit(~all_); used = np.zeros(len(C), bool); used[i] = True; left = ground_error(m, C[:, :2], C[:, 2:4], k)
    per = lambda s: {n: stats(T[s & (ref == j)], w[s & (ref == j)]) for j, n in enumerate(names) if (s & (ref == j)).any()}
    def total(s):
        return {q: stats(np.c_[np.hypot(np.hypot(*T[s].T), np.array([o[q] for o in more])[ref[s]]), np.zeros(int(s.sum()))], w[s])[q] for q in Q}
    a, b = total(held), total(all_)
    return m, set_, used, T, left, dict(checkpoint_error=stats(T[held], w[held]), checkpoint_error_by_reference=per(held), every_window_in_turn=stats(T, w), every_window_by_reference=per(all_), fitted_error=stats(left[used], w[used]),
                                        stated_error=dict(median_m=max(a['median_m'], b['median_m']), p95_m=b['p95_m'], rmse_m=max(a['rmse_m'], b['rmse_m']), checked_windows=len(set(w)), held_back_windows=len(set(w[held]))))
