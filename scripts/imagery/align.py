"""Line a film segment up with a reference picture, coarse to fine, with no hand-marked points.

locate()  finds the area on the film (either way up) on a 16 m picture, starting from nothing.
refine()  resamples the film onto the reference grid with the map found so far, matches window by window, and returns pairs of
          (film pixel, ground point). Each window's matches must agree on one local affine map, so a wrong building cannot vote.
All maps here go from ground (web-map metres, EPSG:3857) to film pixels, which is the direction resampling needs."""
import json, math
import numpy as np
from . import film, match, reference

def scale_at(lat):
    return math.cos(math.radians(lat))   # ground metres per web-map metre

class Ref:
    """A reference GeoTIFF held in memory as grey, with its grid."""
    def __init__(self, path):
        import cv2, rasterio
        with rasterio.open(path) as d:
            self.g = cv2.cvtColor(d.read().transpose(1, 2, 0), cv2.COLOR_RGB2GRAY); self.t = d.transform
    def halve(self, n):
        import cv2
        from affine import Affine
        o = object.__new__(Ref); h, w = self.g.shape[0] // n, self.g.shape[1] // n
        o.g = cv2.resize(self.g[:h * n, :w * n], (w, h), interpolation=cv2.INTER_AREA); o.t = self.t * Affine.scale(n); return o

# ---------- maps ----------
class Poly:
    """Least-squares polynomial map with outlier rejection. order 1, 2 or 3."""
    def __init__(self, order):
        self.order = order
    def _t(self, p):
        q = (np.asarray(p, float).reshape(-1, 2) - self.c) / self.s
        return np.stack([q[:, 0] ** i * q[:, 1] ** j for i in range(self.order + 1) for j in range(self.order + 1 - i)], 1)
    def fit(self, src, dst, w=None):
        src, dst = np.asarray(src, float), np.asarray(dst, float)
        self.c, self.s = src.mean(0), np.maximum(src.std(0), 1e-9)
        w = np.ones(len(src)) if w is None else np.asarray(w, float)
        for _ in range(8):   # Huber weights: a few bad pairs cannot bend the map
            k = np.sqrt(w)[:, None]
            self.k = np.linalg.lstsq(self._t(src) * k, dst * k, rcond=None)[0]
            e = np.hypot(*(self(src) - dst).T); d = 1.48 * np.median(e) + 1e-6
            w = np.where(e < 1.5 * d, 1, 1.5 * d / np.maximum(e, 1e-9)) * (e < 6 * d)
        return self
    def __call__(self, p):
        return self._t(p) @ self.k

def resample(path, fmap, t, w, h, px_film):
    """Film on the ground grid with transform t (w x h). px_film: film pixels per grid pixel, so the film is averaged first when shrinking."""
    import cv2
    s = 16
    gx, gy = np.meshgrid(np.arange(0, w + s, s) + .5, np.arange(0, h + s, s) + .5)
    P = np.stack([t.a * gx.ravel() + t.c, t.e * gy.ravel() + t.f], 1)
    f = fmap(P).reshape(gx.shape + (2,))
    r = max(1, int(px_film * 1.01))
    x0, y0 = np.floor(f.reshape(-1, 2).min(0) - 8 * r).astype(int); x1, y1 = np.ceil(f.reshape(-1, 2).max(0) + 8 * r).astype(int)
    a = film.read(path, x0, y0, int(x1 - x0) // r * r, int(y1 - y0) // r * r, r)
    big = cv2.resize(((f - (x0, y0)) / r - .5).astype(np.float32), None, fx=s, fy=s, interpolation=cv2.INTER_LINEAR)
    # cv2.resize puts grid values at cell centres: sample it so that grid point k lands on pixel k*s
    iy, ix = np.mgrid[0:h, 0:w].astype(np.float32)
    m = cv2.remap(((f - (x0, y0)) / r - .5).astype(np.float32), ix / s, iy / s, cv2.INTER_LINEAR)
    return cv2.remap(a, m[..., 0], m[..., 1], cv2.INTER_CUBIC if r == 1 else cv2.INTER_LINEAR, borderValue=0)

def locate(paths, ref, centre, gsd, n=640, enough=60):
    """Where a point (web-map metres) lies on the film. paths: {segment: file}; ref: about 16 m a pixel; gsd: rough metres per film pixel.
    Returns (segment, Poly order 1 ground -> film pixel, agreeing matches), trying both ways up."""
    lat = reference.lonlat(*centre)[1]; red = ref.t.a * scale_at(lat) / gsd
    px, py = ~ref.t * centre; x0, y0 = max(0, int(px - n / 2)), max(0, int(py - n / 2))
    R = film.stretch(ref.g[y0:y0 + n, x0:x0 + n]); best = (0, None, None)
    for name, path in paths.items():
        W, H = film.size(path); a = film.stretch(film.read(path, reduce=red))
        for turn in (False, True):
            b = a[::-1, ::-1] if turn else a
            for y in range(0, max(1, b.shape[0] - n // 2), n // 2):
                for x in range(0, max(1, b.shape[1] - n // 2), n // 2):
                    v = b[y:y + n, x:x + n]
                    if min(v.shape) < 256 or v.std() < 8:
                        continue
                    p, q, _ = match.loftr(np.ascontiguousarray(v), R, .2); M, ok = match.agree(p, q, 3, 'similarity')
                    if ok.sum() <= best[0]:
                        continue
                    fp = p[ok] + (x, y) + .5
                    if turn:
                        fp = np.array([b.shape[1], b.shape[0]]) - fp
                    g = q[ok] + (x0, y0) + .5
                    G = np.stack([ref.t.a * g[:, 0] + ref.t.c, ref.t.e * g[:, 1] + ref.t.f], 1)
                    best = (int(ok.sum()), name, Poly(1).fit(G, fp * (W / a.shape[1], H / a.shape[0])))
                    if best[0] >= 3 * enough:
                        return best[1], best[2], best[0]
    if best[0] < enough:
        raise RuntimeError(f'the area was not found on this film (best {best[0]} agreeing matches)')
    return best[1], best[2], best[0]

def windows(bbox, t, n, step):
    """Upper-left corners (pixels of grid t) of n x n windows that cover bbox (lon/lat)."""
    x0, y1 = reference.merc(bbox[0], bbox[1]); x1, y0 = reference.merc(bbox[2], bbox[3])
    a, b = ~t * (x0, y0); c, d = ~t * (x1, y1)
    nx, ny = max(1, math.ceil((c - a - n) / step) + 1), max(1, math.ceil((d - b - n) / step) + 1)
    ox, oy = a - ((nx - 1) * step + n - (c - a)) / 2, b - ((ny - 1) * step + n - (d - b)) / 2
    return [(int(ox + i * step), int(oy + j * step)) for j in range(ny) for i in range(nx)]

def refine(path, fmap, ref, spots, n=640, tol=2.5, conf=.3, need=12, log=None):
    """Rows [ground x, ground y, film x, film y, confidence, window]."""
    from affine import Affine
    out = []
    for i, (x, y) in enumerate(spots):
        if x < 0 or y < 0 or x + n > ref.g.shape[1] or y + n > ref.g.shape[0]:
            continue
        t = ref.t * Affine.translation(x, y); c = t * (n / 2, n / 2)
        e = np.array([c, (c[0] + ref.t.a, c[1])]); px = float(np.hypot(*np.diff(fmap(e), axis=0)[0]))
        F = resample(path, fmap, t, n, n, px)
        if (F > 4).mean() < .5 or F.std() < 6:
            continue
        p, q, w = match.loftr(film.stretch(F), film.stretch(ref.g[y:y + n, x:x + n]), conf)
        M, ok = match.agree(p, q, tol)
        if ok.sum() < need or M is None or abs(np.linalg.det(M[:, :2]) - 1) > .15:
            continue
        G = lambda z: np.stack([t.a * (z[:, 0] + .5) + t.c, t.e * (z[:, 1] + .5) + t.f], 1)
        out.append(np.c_[G(q[ok]), fmap(G(p[ok])), w[ok], np.full(ok.sum(), i)])
        if log:
            log(i, len(spots), int(ok.sum()))
    return np.vstack(out) if out else np.zeros((0, 6))
