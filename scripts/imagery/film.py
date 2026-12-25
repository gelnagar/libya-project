"""Reading film scans: windows of a segment at any reduction, and joining two segments of one frame to a fraction of a pixel."""
import json, os
import numpy as np

def scene_record(entity, root='archive/imagery/scenes', cache=None):
    for p in ([f'{cache}/{entity}.json'] if cache else []) + [f'{root}/{entity}.json']:
        if os.path.exists(p):
            return json.load(open(p))
    raise FileNotFoundError(f'no record for {entity}: download it first')

def segment_path(rec, seg, cache):
    """The local copy if there is one, otherwise the shared cache read over the network (only the parts asked for)."""
    p = f'{cache}/{seg}'
    return p if os.path.exists(p) else '/vsicurl/' + rec['cache'] + seg

def read(path, x=0, y=0, w=None, h=None, reduce=1):
    """Grey uint8 window. reduce averages reduce x reduce film pixels into one. Parts outside the scan are 0."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.windows import Window
    with rasterio.open(path) as d:
        w, h = w or d.width, h or d.height
        return d.read(1, window=Window(x, y, w, h), out_shape=(max(1, round(h / reduce)), max(1, round(w / reduce))),
                      resampling=Resampling.average if reduce > 1 else Resampling.nearest, boundless=True, fill_value=0)

def size(path):
    import rasterio
    with rasterio.open(path) as d:
        return d.width, d.height

def stretch(a, lo=1, hi=99):
    """Spread the used tones over 0-255, for matching only."""
    v = a[a > 4]
    if v.size < 100:
        return a
    p, q = np.percentile(v, (lo, hi))
    return np.clip((a.astype(np.float32) - p) / max(1, q - p) * 255, 0, 255).astype(np.uint8)

def join(a, b, reduce=16, win=768, grid=(4, 12)):
    """Affine that takes pixels of segment b to pixels of segment a (b follows a along x). The same strip of film is in both scans,
    so windows of it can be compared directly. Returns (2x3 matrix, spread in pixels, windows used) or (None, reason, n)."""
    import cv2
    A, B = read(a, reduce=reduce).astype(np.float32), read(b, reduce=reduce).astype(np.float32)
    hp = lambda i: i - cv2.GaussianBlur(i, (0, 0), 4)
    A, B = hp(A), hp(B)
    m = B.shape[0] // 8
    strip = B[m:-m, 8:8 + 40]                          # b's leading edge, looked for in a's trailing third
    zone = A[:, 2 * A.shape[1] // 3:]
    r = cv2.matchTemplate(zone, strip, cv2.TM_CCOEFF_NORMED)
    _, score, _, loc = cv2.minMaxLoc(r)
    if score < 0.25:
        return None, f'overlap not found (score {score:.2f})', 0
    dx, dy = (loc[0] + 2 * A.shape[1] // 3 - 8) * reduce, (loc[1] - m) * reduce
    (wa, ha), (wb, hb) = size(a), size(b)
    over = wa - dx
    src, dst = [], []
    hann = cv2.createHanningWindow((win, win), cv2.CV_32F)
    for i in range(grid[0]):
        for j in range(grid[1]):
            xb = int((over - win) * (i + .5) / grid[0]); yb = int(hb * .06 + (hb * .88 - win) * (j + .5) / grid[1])
            if xb < 0:
                continue
            p = read(a, dx + xb, dy + yb, win, win).astype(np.float32); q = read(b, xb, yb, win, win).astype(np.float32)
            if min(p.std(), q.std()) < 3:
                continue
            (sx, sy), c = cv2.phaseCorrelate(hp(q), hp(p), hann)
            if c > .15:
                src.append((xb + win / 2, yb + win / 2)); dst.append((dx + xb + win / 2 + sx, dy + yb + win / 2 + sy))
    if len(src) < 6:
        return None, f'only {len(src)} windows agree', len(src)
    M, ok = cv2.estimateAffine2D(np.array(src), np.array(dst), method=cv2.RANSAC, ransacReprojThreshold=1.0)
    ok = ok.ravel().astype(bool)
    e = np.array(src) @ M[:, :2].T + M[:, 2] - np.array(dst)
    return M, float(np.sqrt((e[ok] ** 2).sum(1).mean())), int(ok.sum())

def detail(path, spots, gsd, win=1024):
    """How fine the film really is at some places: the smallest pattern (metres per light-dark pair) that still stands above the grain.
    The grain level is taken from the finest ring of the spectrum, where no scene detail is left. Returns the median over the spots
    and the share of the picture's fine contrast that a coarser pixel size would throw away: {pixel size in m: share}."""
    out, lost = [], {}
    wn = np.outer(np.hanning(win), np.hanning(win)); fy, fx = np.meshgrid(np.fft.fftfreq(win), np.fft.fftfreq(win), indexing='ij'); fr = np.hypot(fx, fy)
    edges = np.linspace(0, .5, 65); mid = (edges[1:] + edges[:-1]) / 2; ring = np.digitize(fr, edges) - 1
    for x, y in spots:
        a = read(path, int(x - win / 2), int(y - win / 2), win, win).astype(np.float32)
        if a.std() < 5:
            continue
        S = np.abs(np.fft.fft2((a - a.mean()) * wn)) ** 2; p = np.array([S[ring == i].mean() for i in range(64)]); n = p[60:].mean(); sig = np.maximum(p - n, 0)
        above = np.nonzero(p > 2 * n)[0]; f = mid[above.max()] if len(above) else mid[0]; out.append(gsd / f)
        w = sig * mid * (mid > .1); t = w.sum() or 1
        for g in (.5, .6, .8, 1.0, 1.25, 2.0):
            lost.setdefault(g, []).append(float(w[mid > gsd / (2 * g)].sum() / t))
    return dict(finest_pair_m=round(float(np.median(out)), 2), spots=len(out), fine_contrast_lost={g: round(float(np.median(v)), 3) for g, v in lost.items()})

def frame_edges(path, reduce=16, bands=64, zone=.16):
    """The long edges of the exposed picture on a scan, as two straight lines ((slope, y at x=0) for top and bottom, in scan pixels).
    In each band of columns the strongest lasting step from border to picture is a vote; the line most bands agree on wins, so titles printed on
    the border, clouds and dark water do not matter. Also returns the share of bands that agree, for top and bottom."""
    import cv2
    a = cv2.GaussianBlur(read(path, reduce=reduce).astype(np.float32), (0, 0), 1.5); h, w = a.shape; n = int(h * zone); c = np.linspace(0, w, bands + 1).astype(int); out = []
    for flip in (False, True):
        b = a[::-1] if flip else a; pts = []
        for i in range(bands):
            v = np.sort(b[:n, c[i]:c[i + 1]], axis=1)[:, (c[i + 1] - c[i]) // 4: -(c[i + 1] - c[i]) // 4].mean(1); q = np.r_[0, np.cumsum(v)]; g = np.zeros(n); y = np.arange(1, n - 1)
            lo, hi = np.maximum(0, y - 24), np.minimum(n, y + 24)   # a lasting step: a thin printed line does not count
            g[1:-1] = np.maximum(0, (q[hi] - q[y]) / (hi - y) - (q[y] - q[lo]) / (y - lo)) / (v.mean() + 3)
            for y in sorted(np.argsort(-g[4:])[:12] + 4):
                pts.append(((c[i] + c[i + 1]) / 2, y + 1.0, i, float(g[y])))
        P = np.array(pts); best = (0, None)
        for s in np.linspace(-.02, .02, 81):
            q = P[:, 1] - s * P[:, 0]
            for y0 in np.unique(np.round(q)):
                ok = np.abs(q - y0) <= 1.5; k = np.zeros(bands); np.maximum.at(k, P[ok, 2].astype(int), P[ok, 3]); score = np.sqrt(k).sum()
                if score > best[0]:
                    best = (score, (s, float(np.median(q[ok])), len(set(P[ok, 2]))))
        s, y0, votes = best[1]
        out.append(((-s, (h - y0) * reduce) if flip else (s, y0 * reduce), votes / bands))
    return out[0][0], out[1][0], (round(out[0][1], 2), round(out[1][1], 2))
