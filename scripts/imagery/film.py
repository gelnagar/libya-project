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
