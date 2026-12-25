"""Line a film segment up with a reference picture, coarse to fine, with no hand-marked points.

locate()  finds the area on the film (either way up) on a 16 m picture, starting from nothing.
refine()  resamples the film onto the reference grid with the map found so far, matches window by window, and returns pairs of
          (film pixel, ground point). Each window's matches must agree on one local affine map, so a wrong building cannot vote.
All maps here go from ground (web-map metres, EPSG:3857) to film pixels, which is the direction resampling needs."""
import json, math, os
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
    def dump(self):
        return dict(order=self.order, centre=self.c.tolist(), scale=self.s.tolist(), k=self.k.tolist())
    @staticmethod
    def load(d):
        o = Poly(d['order']); o.c, o.s, o.k = np.array(d['centre']), np.array(d['scale']), np.array(d['k']); return o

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
    iy, ix = np.mgrid[0:h, 0:w].astype(np.float32)
    m = cv2.remap(((f - (x0, y0)) / r - .5).astype(np.float32), ix / s, iy / s, cv2.INTER_LINEAR)
    return cv2.remap(a, m[..., 0], m[..., 1], cv2.INTER_CUBIC if r == 1 else cv2.INTER_LINEAR, borderValue=0)

TURNS = {'declassii': (1, 3)}   # quarter turns (counter-clockwise) that can put north up: KH-7 strips run north-south along the scan
PAN = (0, 2)                    # panoramic cameras (CORONA, KH-9) scan east-west

def unturn(p, k, w, h):
    """Points on np.rot90(a, k) back to points on a, which is w x h."""
    x, y = p[:, 0], p[:, 1]
    return np.stack([(x, y), (w - y, x), (w - x, h - y), (y, h - x)][k], 1)

def _probe(a):
    path, red, k, x, y, n, turned = a
    W, H = film.size(path); key = (path, red)
    if key not in _G:
        _G[key] = film.stretch(film.read(path, reduce=red))
    f = _G[key]; b = np.rot90(f, k); v = b[y:y + n, x:x + n]
    if min(v.shape) < 200 or v.std() < 8:
        return 0, None
    R, t = _G['coarse']; p, q, _ = match.loftr(np.ascontiguousarray(v), R, .2); M, ok = match.agree(p, q, 3, 'similarity')
    if M is None or not .8 < math.hypot(*M[:, 0]) < 1.25 or ok.sum() < 8:
        return 0, None
    fp = unturn(p[ok] + (x, y) + .5, k, f.shape[1], f.shape[0]) * (W / f.shape[1], H / f.shape[0]); g = q[ok] + .5
    return int(ok.sum()), (path, Poly(1).fit(np.stack([t.a * g[:, 0] + t.c, t.e * g[:, 1] + t.f], 1), fp).dump())

def expected(footprint, lon, lat, k, n_segments):
    """Rough place of a point along the film, as segment number + fraction, from the archive's own (approximate) frame corners."""
    P = np.array(footprint, float); c = math.cos(math.radians(lat)); P = P * (c, 1)
    e = [(P[i], P[i + 1]) for i in range(len(P) - 1)]; a, b = max(e, key=lambda s: np.hypot(*(s[1] - s[0])))
    d = (b - a) / np.hypot(*(b - a)); u = P @ d; f = (np.array([lon * c, lat]) @ d - u.min()) / (u.max() - u.min())
    along = d[0] if k in (0, 2) else d[1]              # does the long side run east (north)?
    f = f if along > 0 else 1 - f                       # now counted from the west (south)
    return (f if k in (0, 1) else 1 - f) * n_segments

class NotFound(RuntimeError):
    pass

def locate(paths, ref, centre, gsd, turns=PAN, footprint=None, segments=None, n=512, enough=60, workers=4):
    """Where a point (web-map metres) lies on the film. paths: {segment: file} in film order; ref: about 16 m a pixel; gsd: rough metres
    per film pixel. Tries the likeliest windows first. Returns (segment, Poly order 1 ground -> film pixel, agreeing matches)."""
    import multiprocessing as mp
    lon, lat = reference.lonlat(*centre); red = ref.t.a * scale_at(lat) / gsd; from affine import Affine
    px, py = ~ref.t * centre; x0, y0 = max(0, int(px - n / 2)), max(0, int(py - n / 2))
    _G['coarse'] = film.stretch(ref.g[y0:y0 + n, x0:x0 + n]), ref.t * Affine.translation(x0, y0)
    jobs = []
    for letter, path in paths.items():
        i = ord(letter) - 97; W, H = film.size(path); w, h = round(W / red), round(H / red)
        for k in turns:
            bw, bh = (w, h) if k % 2 == 0 else (h, w)
            for y in range(0, max(1, bh - n // 2), n // 2):
                for x in range(0, max(1, bw - n // 2), n // 2):
                    f = unturn(np.array([[x + n / 2, y + n / 2]]), k, w, h)[0, 0] / w
                    far = abs(i + f - expected(footprint, lon, lat, k, segments or len(paths))) if footprint else 0
                    jobs.append((far, (path, red, k, x, y, n, 0)))
    jobs = [j for _, j in sorted(jobs, key=lambda j: j[0])]; best = (0, None); tried = 0
    with mp.get_context('fork').Pool(workers, _worker, (1,)) as p:
        for r in p.imap_unordered(_probe, jobs):
            tried += 1
            if r[0] > best[0]:
                best = r
            if best[0] >= 2 * enough:
                p.terminate(); break
    if best[0] < enough:
        raise NotFound(f'the area was not found on this film (best {best[0]} agreeing matches in {tried} windows)')
    path, m = best[1]
    return [s for s, q in paths.items() if q == path][0], Poly.load(m), best[0], tried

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

# ---------- one frame, all the way, in parallel and resumable ----------
_G = {}

def _worker(threads):
    import torch
    torch.set_num_threads(threads); match.net()

def _spot(a):
    path, m, level, i, xy, n = a
    return i, refine(path, Poly.load(m), _G[level], [xy], n).tolist()

def _pool(fn, jobs, workers, done):
    import multiprocessing as mp
    with mp.get_context('fork').Pool(workers, _worker, (1,)) as p:   # one core each: measured 1.5x faster than one matcher on all cores
        for r in p.imap_unordered(fn, jobs):
            done(r)

def on_land(spots, t, n, land, least=.15):
    from shapely.geometry import box
    out = []
    for x, y in spots:
        a = reference.lonlat(*(t * (x, y + n))); b = reference.lonlat(*(t * (x + n, y))); q = box(*a, *b)
        if land is None or land.intersection(q).area >= least * q.area:
            out.append((x, y))
    return out

def fit_frame(paths, bbox, refs, ref13, gsd, work, land=None, turns=PAN, footprint=None, segments=None, workers=4, n=640, step=640, margin=.003, say=print):
    """Match one frame over bbox. refs: 1 m reference pictures [(name, file)], first the main one; the others are only tried where the
    ones before found too little. Every finished window is written down at once, so a stopped run carries on where it was.
    Returns (segment, rows [ground x, ground y, film x, film y, confidence, window, reference number])."""
    os.makedirs(work, exist_ok=True); cj, wj = f'{work}/coarse.json', f'{work}/windows.jsonl'
    main = Ref(refs[0][1])
    if os.path.exists(cj):
        c = json.load(open(cj)); seg = c['segment']; m = Poly.load(c['map'])
    else:
        seg, m, k, tried = locate(paths, Ref(ref13), reference.merc((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2), gsd, turns, footprint, segments, workers=workers)
        say(f'found on segment {seg} ({k} agreeing matches, {tried} windows tried)')
        _G['4m'] = main.halve(4); sp = on_land(windows(bbox, _G['4m'].t, n, 400), _G['4m'].t, n, land); P = []
        _pool(_spot, [(paths[seg], m.dump(), '4m', i, xy, n) for i, xy in enumerate(sp)], workers, lambda r: P.extend(r[1]))
        if len(P) < 100:
            raise RuntimeError(f'too few matches at the 4 m level ({len(P)})')
        P = np.array(P); m = Poly(2).fit(P[:, :2], P[:, 2:4]); json.dump(dict(segment=seg, map=m.dump(), pairs=len(P)), open(cj, 'w'))
        say(f'4 m level: {len(P)} pairs from {len(sp)} windows')
    b = (bbox[0] - margin, bbox[1] - margin, bbox[2] + margin, bbox[3] + margin); sp = on_land(windows(b, main.t, n, step), main.t, n, land); got = {}
    if os.path.exists(wj):
        for l in open(wj):
            r = json.loads(l); got[(r['window'], r.get('ref', 0))] = r['pairs']
    with open(wj, 'a') as f:
        for j, (name, path) in enumerate(refs):
            _G['1m'] = main if j == 0 else Ref(path)
            here = [on_grid(xy, main.t, _G['1m'].t) for xy in sp]
            weak = [i for i in range(len(sp)) if j == 0 or sum(len(got.get((i, q), [])) for q in range(j)) < 40]
            todo = [(paths[seg], m.dump(), '1m', i, here[i], n) for i in weak if (i, j) not in got]
            def done(r):
                i, p = r; q = [[round(v, 2) for v in a[:5]] for a in p]; got[(i, j)] = q
                f.write(json.dumps(dict(window=i, ref=j, name=name, pairs=q)) + '\n'); f.flush()
            if todo:
                say(f'1 m level against {name}: {len(todo)} windows'); _pool(_spot, todo, workers, done)
    A = [[*a[:5], i, j] for (i, j) in sorted(got) if j < len(refs) for a in got[(i, j)]]
    say(f'1 m level: {len(A)} pairs, {len({i for (i, j), v in got.items() if v})} of {len(sp)} windows matched')
    return seg, np.array(A)

def on_grid(xy, t, u):
    """The same corner on another reference's grid."""
    x, y = ~u * (t * xy); return int(round(x)), int(round(y))
