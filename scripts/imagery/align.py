"""Line a film segment up with a reference picture, coarse to fine, with no hand-marked points.

locate()  finds the area on the film (either way up) on a 16 m picture, starting from nothing, and confirms it at 8 m.
refine()  resamples the film onto the reference grid with the map found so far, matches window by window, and returns pairs of
          (film pixel, ground point). Each window's matches must agree on one local affine map, so a wrong building cannot vote.
All maps here go from ground (web-map metres, EPSG:3857) to film pixels, which is the direction resampling needs."""
import json, math, os
import numpy as np
from . import film, match, reference

def scale_at(lat):
    return math.cos(math.radians(lat))   # ground metres per web-map metre

class Ref:
    """A reference picture held in memory as grey, with its grid: a colour edition, or a finished film layer (grey + alpha).
    pixel: bring a finer picture down to about this pixel size (web-map metres). shift: added to its coordinates (web-map metres)."""
    def __init__(self, path, pixel=None, shift=(0.0, 0.0)):
        import cv2, rasterio
        from affine import Affine
        from rasterio.enums import Resampling
        with rasterio.open(path) as d:
            f = max(1, round(pixel / d.transform.a)) if pixel else 1; s = (d.count, d.height // f, d.width // f); a = d.read(out_shape=s, resampling=Resampling.average)
            self.g = cv2.cvtColor(np.ascontiguousarray(a[:3].transpose(1, 2, 0)), cv2.COLOR_RGB2GRAY) if d.count >= 3 else np.where(a[1] > 127, a[0], 0).astype(np.uint8) if d.count == 2 else a[0]
            self.t = Affine.translation(*shift) * d.transform * Affine.scale(f)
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
        given = w = np.ones(len(src)) if w is None else np.asarray(w, float)
        for _ in range(8):   # Huber weights: a few bad pairs cannot bend the map
            k = np.sqrt(w)[:, None]
            self.k = np.linalg.lstsq(self._t(src) * k, dst * k, rcond=None)[0]
            e = np.hypot(*(self(src) - dst).T); d = 1.48 * np.median(e) + 1e-6
            w = given * np.where(e < 1.5 * d, 1, 1.5 * d / np.maximum(e, 1e-9)) * (e < 6 * d)
        return self
    def __call__(self, p):
        return self._t(p) @ self.k
    def dump(self):
        return dict(order=self.order, centre=self.c.tolist(), scale=self.s.tolist(), k=self.k.tolist())
    @staticmethod
    def load(d):
        o = Poly(d['order']); o.c, o.s, o.k = np.array(d['centre']), np.array(d['scale']), np.array(d['k']); return o

class Moved:
    """The same map with one window's own small shift on the film."""
    def __init__(self, m, d):
        self.m, self.d = m, np.asarray(d, float)
    def __call__(self, p):
        return self.m(p) + self.d

class On:
    """The same map continued on a neighbouring scan piece of the same film: that piece's pixels, by the 2 x 3 matrix that takes the main
    piece's pixels to it."""
    def __init__(self, m, M):
        self.m, self.M = m, np.asarray(M, float)
    def __call__(self, p):
        return apply(self.M, self.m(p))

def apply(M, p):
    M = np.asarray(M, float); return np.asarray(p, float) @ M[:, :2].T + M[:, 2]

def inverse(M):
    M = np.asarray(M, float); A = np.linalg.inv(M[:, :2]); return np.c_[A, -A @ M[:, 2]]

def enlarge(v, w, h, s):
    """Exact bilinear values at every pixel from values at every s-th pixel. (Older OpenCV versions round such positions to 1/32 of a step.)"""
    def along(a, n):
        q = np.arange(n) / s; i = q.astype(int); f = (q - i).astype(a.dtype); return a[:, i] * (1 - f) + a[:, i + 1] * f
    return along(along(v, w).T, h).T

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
    m = [enlarge((f[..., i] - (x0, y0)[i]) / r - .5, w, h, s).astype(np.float32) for i in (0, 1)]
    return cv2.remap(a, m[0], m[1], cv2.INTER_CUBIC if r == 1 else cv2.INTER_LINEAR, borderValue=0)

TURNS = {'declassii': (1, 3)}   # quarter turns (counter-clockwise) that can put north up: KH-7 strips run north-south along the scan
PAN = (0, 2)                    # panoramic cameras (CORONA, KH-9) scan east-west

def unturn(p, k, w, h):
    """Points on np.rot90(a, k) back to points on a, which is w x h."""
    x, y = p[:, 0], p[:, 1]
    return np.stack([(x, y), (w - y, x), (w - x, h - y), (y, h - x)][k], 1)

def _probe(a):
    """One film window against the coarse reference; what agrees is then checked at 8 m a pixel around the place itself, so a chance
    likeness cannot pass. Returns (agreeing matches at 8 m, (file, map))."""
    from affine import Affine
    path, red, k, x, y, n, centre = a
    W, H = film.size(path); key = (path, red)
    if key not in _G:
        _G[key] = film.stretch(film.read(path, reduce=red))
    f = _G[key]; b = np.rot90(f, k); v = b[y:y + n, x:x + n]
    if min(v.shape) < 200 or v.std() < 8:
        return 0, None
    R, t, fine = _G['coarse']; p, q, _ = match.loftr(np.ascontiguousarray(v), R, .2); M, ok = match.agree(p, q, 3, 'similarity')
    if M is None or not .8 < math.hypot(*M[:, 0]) < 1.25 or ok.sum() < 12:
        return 0, None
    fp = unturn(p[ok] + (x, y) + .5, k, f.shape[1], f.shape[0]) * (W / f.shape[1], H / f.shape[0]); g = q[ok] + .5
    m = Poly(1).fit(np.stack([t.a * g[:, 0] + t.c, t.e * g[:, 1] + t.f], 1), fp); n8 = min(640, *(v // 32 * 32 for v in fine.g.shape)); c = ~fine.t * centre
    at = [min(max(0, int(c[i] - n8 / 2)), fine.g.shape[1 - i] - n8) for i in (0, 1)]; P = refine(path, m, fine, [at], n8, need=30)
    return (len(P), (path, Poly(1).fit(P[:, :2], P[:, 2:4]).dump())) if len(P) else (0, None)

def expected(footprint, lon, lat, k, n_segments):
    """Rough place of a point along the film, as segment number + fraction, from the archive's own (approximate) frame corners."""
    P = np.array(footprint, float); c = math.cos(math.radians(lat)); P = P * (c, 1)
    e = [(P[i], P[i + 1]) for i in range(len(P) - 1)]; a, b = max(e, key=lambda s: np.hypot(*(s[1] - s[0])))
    d = (b - a) / np.hypot(*(b - a)); u = P @ d; f = (np.array([lon * c, lat]) @ d - u.min()) / (u.max() - u.min())
    along = d[0] if k in (0, 2) else d[1]              # does the long side run east (north)?
    f = f if along > 0 else 1 - f                       # now counted from the west (south)
    return (f if k in (0, 1) else 1 - f) * n_segments

def aim(bbox, footprint=None):
    """The place to look for on a frame (lon, lat): the middle of that part of the area which the archive says the frame shows."""
    from shapely.geometry import Polygon, box
    B = box(*bbox); g = Polygon(footprint).buffer(0).intersection(B) if footprint else B; c = (B if g.is_empty else g).centroid; return c.x, c.y

class NotFound(RuntimeError):
    pass

def locate(paths, refs, centre, gsd, turns=PAN, footprint=None, segments=None, n=512, enough=40, workers=4, say=print):
    """Where a point (web-map metres) lies on the film. paths: {segment: file} in film order; gsd: rough metres per film pixel;
    refs: [(name, picture at about 16 m a pixel, the same at about 8 m)], tried in turn. The likeliest windows go first.
    Returns (segment, Poly order 1 ground -> film pixel, agreeing matches, windows tried, name)."""
    import multiprocessing as mp
    lon, lat = reference.lonlat(*centre); from affine import Affine; best = 0; total = 0
    for name, ref, fine in refs:
        red = ref.t.a * scale_at(lat) / gsd; px, py = ~ref.t * centre; x0, y0 = max(0, int(px - n / 2)), max(0, int(py - n / 2)); jobs = []
        _G['coarse'] = film.stretch(ref.g[y0:y0 + n, x0:x0 + n]), ref.t * Affine.translation(x0, y0), fine
        for letter, path in paths.items():
            i = ord(letter) - 97; W, H = film.size(path); w, h = round(W / red), round(H / red)
            for k in turns:
                bw, bh = (w, h) if k % 2 == 0 else (h, w)
                for y in range(0, max(1, bh - n // 2), n // 2):
                    for x in range(0, max(1, bw - n // 2), n // 2):
                        f = unturn(np.array([[x + n / 2, y + n / 2]]), k, w, h)[0, 0] / w
                        far = abs(i + f - expected(footprint, lon, lat, k, segments or len(paths))) if footprint else 0
                        jobs.append((far, (path, red, k, x, y, n, centre)))
        jobs = [j for _, j in sorted(jobs, key=lambda j: j[0])]
        with mp.get_context('fork').Pool(workers, _worker, (1,)) as p:
            for r in p.imap(_probe, jobs):               # in order: the first good window wins, not the first to finish, so every run starts alike
                total += 1; best = max(best, r[0])
                if r[0] >= enough:
                    p.terminate(); path, m = r[1]; return [s for s, q in paths.items() if q == path][0], Poly.load(m), r[0], total, name
        say(f'not found against {name} ({len(jobs)} windows, best {best} agreeing matches)')
    raise NotFound(f'the area was not found on this film (best {best} agreeing matches in {total} windows)')

def windows(bbox, t, n, step):
    """Upper-left corners (pixels of grid t) of n x n windows that cover bbox (lon/lat)."""
    x0, y1 = reference.merc(bbox[0], bbox[1]); x1, y0 = reference.merc(bbox[2], bbox[3])
    a, b = ~t * (x0, y0); c, d = ~t * (x1, y1)
    nx, ny = max(1, math.ceil((c - a - n) / step) + 1), max(1, math.ceil((d - b - n) / step) + 1)
    ox, oy = a - ((nx - 1) * step + n - (c - a)) / 2, b - ((ny - 1) * step + n - (d - b)) / 2
    return [(int(ox + i * step), int(oy + j * step)) for j in range(ny) for i in range(nx)]

def refine(path, fmap, ref, spots, n=640, tol=2.5, conf=.3, need=12, log=None):
    """Rows [ground x, ground y, film x, film y, confidence, brightness of the film around it, window]."""
    import cv2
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
        G = lambda z: np.stack([t.a * (z[:, 0] + .5) + t.c, t.e * (z[:, 1] + .5) + t.f], 1); at = p[ok].astype(int)
        out.append(np.c_[G(q[ok]), fmap(G(p[ok])), w[ok], cv2.blur(F, (13, 13))[at[:, 1], at[:, 0]], np.full(ok.sum(), i)])
        if log:
            log(i, len(spots), int(ok.sum()))
    return np.vstack(out) if out else np.zeros((0, 7))

# ---------- one frame, all the way, in parallel and resumable ----------
_G = {}

def _worker(threads):
    try:
        import torch
        torch.set_num_threads(threads); match.net()
    except Exception:                                        # a pool starts a worker that fails here again and again, for ever; its first job meets the same error and reports it
        pass

def _keep(path, obj):
    """Whole file or nothing: a run stopped here leaves no half file for the next one to trip over."""
    with open(path + '.part', 'w') as f:
        json.dump(obj, f)
    os.replace(path + '.part', path)

def _spot(a):
    path, m, d, M, level, i, xy, n = a; m = Moved(Poly.load(m), d)
    if M is None:
        return i, refine(path, m, _G[level], [xy], n).tolist()
    P = refine(path, On(m, inverse(M)), _G[level], [xy], n); P[:, 2:4] = apply(M, P[:, 2:4]); return i, P.tolist()      # counted in the main piece's pixels

def neighbours(paths, seg, m, bbox, land=None, segments=None, near=200, say=print):
    """The other scan pieces of this frame that the area runs over. A strip of film is in both scans, so the two are joined by measurement
    (film.join), never by guess. Returns {letter: dict(matrix from its pixels to the main piece's, spread in pixels, windows compared)}."""
    from shapely.geometry import Point
    g = [(x, y) for x in np.linspace(bbox[0], bbox[2], 25) for y in np.linspace(bbox[1], bbox[3], 25)]; g = [p for p in g if land is None or land.contains(Point(p))] or g
    out = {}; P = m(np.array([reference.merc(*p) for p in g])); W, H = film.size(paths[seg]); P = P[(P[:, 1] > 0) & (P[:, 1] < H)]
    for step, beyond in ((-1, P[:, 0] < near), (1, P[:, 0] > W - near)):
        o = chr(ord(seg) + step)
        if beyond.any() and o not in paths and 'a' <= o < chr(97 + (segments or 0)):
            say(f'the area runs on over piece {o}, which is not on this machine: that part stays empty')
        if beyond.any() and o in paths:
            a, b = (o, seg) if step < 0 else (seg, o); M, spread, n = film.join(paths[a], paths[b])
            if M is None or spread > 1:
                say(f'piece {o} could not be joined to piece {seg} ({spread})'); continue
            out[o] = dict(matrix=(inverse(M) if step < 0 else np.asarray(M)).tolist(), spread_px=round(spread, 2), windows=n)
            say(f'the area runs on over piece {o}: joined to piece {seg} within {spread:.2f} film pixels ({n} windows)')
    return out

def piece_of(m, pieces, W, t, xy, n):
    """The scan piece that holds most of a window: (letter or None for the main piece, matrix)."""
    x, y = np.meshgrid(np.linspace(0, n, 9), np.linspace(0, n, 9)); P = m(np.stack([t.a * (xy[0] + x.ravel()) + t.c, t.e * (xy[1] + y.ravel()) + t.f], 1)); best = (float(((P[:, 0] > 0) & (P[:, 0] < W)).mean()), None, None)
    for o, q in pieces.items():
        v = apply(inverse(q['matrix']), P)[:, 0]; s = float(((v > 0) & (v < W)).mean()); best = (s, o, q['matrix']) if s > best[0] + .02 else best
    return best[1:]

def _pool(fn, jobs, workers, done):
    import multiprocessing as mp
    with mp.get_context('fork').Pool(workers, _worker, (1,)) as p:   # one core each: measured about a fifth faster than one matcher on all four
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

def taken_up(path, refs):
    """What an earlier run of this frame already matched: {(window, reference number): pairs}. Lines are known by the reference's name and
    version, since the list of references can grow and a finished layer used as one can be remade."""
    got = {}
    if os.path.exists(path):
        number = {(q[0], q[3]): j for j, q in enumerate(refs)}; T = open(path).read()
        for l in T.splitlines():
            try:
                r = json.loads(l)
            except ValueError:                               # a line cut short when a run was stopped: that window is done again
                continue
            j = number.get((r.get('name'), r.get('version', '')))
            if j is not None:
                got[(r['window'], j)] = r['pairs']
        if T and not T.endswith('\n'):
            open(path, 'a').write('\n')
    return got

def half_sharp(refs, main, sp, m, n, job, keep, workers, say, least=20, most=25):
    """Every window once at 2 m a pixel, which takes a quarter of the time of the 1 m level. It gives a better common map, each window's
    own small shift on the film (hills, a bend in the film), so that the 1 m level starts in the right place and does not depend on how good
    the 4 m map happened to be, and the windows that show nothing alike at all, which the 1 m level then leaves out.
    Returns (map, {window: shift in film pixels}, {(window, reference, its version)} without any match). keep: file for the result."""
    known = [[name, version] for name, _, _, version in refs]; c = json.load(open(keep)) if os.path.exists(keep) else {}
    if c.get('refs') == known:                               # made with these very references; after one is remade or added it is done again
        return Poly.load(c['map']), {int(i): d for i, d in c['shifts'].items()}, {tuple(q) for q in c['nothing']}
    got, nothing = {}, []
    for j, (name, path, shift, version) in enumerate(refs):
        _G['2m'] = main.halve(2) if j == 0 else Ref(path, main.t.a * 2, shift); todo = [i for i in range(len(sp)) if len(got.get(i, [])) < least]; res = {}
        _pool(_spot, [job('2m', i, on_grid(sp[i], main.t, _G['2m'].t), n // 2) for i in todo], workers, lambda r: res.__setitem__(r[0], r[1]))
        for i in sorted(res):
            got[i] = max(got.get(i, []), res[i], key=len)
            if not res[i]:
                nothing.append((i, name, version))
    good = {i: np.array(v) for i, v in sorted(got.items()) if len(v) >= least}
    if len(good) >= 8:
        P = np.vstack(list(good.values())); w = np.concatenate([np.full(len(v), 1 / len(v)) for v in good.values()]); m = Poly(2).fit(P[:, :2], P[:, 2:4], w)
    own = {i: np.median(v[:, 2:4] - m(v[:, :2]), 0).round(2).tolist() for i, v in good.items()}; own = {i: d for i, d in own.items() if math.hypot(*d) < most}
    _keep(keep, dict(refs=known, map=m.dump(), shifts=own, nothing=nothing, windows=len(sp), found=len(good)))
    say(f'2 m level: {len(good)} of {len(sp)} windows found, each with its own shift ({np.median([math.hypot(*d) for d in own.values()] or [0]):.1f} film pixels in the middle, {max([math.hypot(*d) for d in own.values()] or [0]):.1f} at most)')
    return m, own, set(nothing)

def fit_frame(paths, bbox, refs, ref13, gsd, work, land=None, turns=PAN, footprint=None, segments=None, workers=4, n=640, step=640, margin=.003, say=print):
    """Match one frame over bbox. refs: 1 m reference pictures [(name, file, shift, version)], first the main one; the others are only tried
    where the ones before found too little. Every finished window is written down at once, with the version of the reference it was compared
    with, so a stopped run carries on where it was and a remade reference is not mistaken for the old one. work: a folder for exactly
    this area and main reference. Returns (segment, rows [ground x, ground y, film x, film y, confidence, window, reference number, film
    brightness], neighbouring pieces used, column and row of every window)."""
    os.makedirs(work, exist_ok=True); cj, wj = f'{work}/coarse.json', f'{work}/windows.jsonl'
    main = Ref(refs[0][1]); k = scale_at((bbox[1] + bbox[3]) / 2)
    def job(level, i, xy, n, d=(0, 0)):
        o, M = piece_of(m, pieces, film.size(paths[seg])[0], _G[level].t, xy, n); return paths[o or seg], m.dump(), d, M, level, i, xy, n
    if os.path.exists(cj):
        c = json.load(open(cj)); seg = c['segment']; m = Poly.load(c['map']); pieces = c['pieces'] if 'pieces' in c else neighbours(paths, seg, m, bbox, land, segments, say=say)
    else:
        near = [(q[0], Ref(q[1], 8 / k, q[2])) for q in refs[1:3]]; wide = [(name, r.halve(2), r) for name, r in near] + [(refs[0][0], Ref(ref13), main.halve(8))]   # old film resembles old film most
        seg, m, c, tried, by = locate(paths, wide, reference.merc(*aim(bbox, footprint)), gsd, turns, footprint, segments, workers=workers, say=say)
        say(f'found on segment {seg} against {by} ({c} agreeing matches at 8 m, {tried} windows tried)'); sp = None; got = {}; pieces = neighbours(paths, seg, m, bbox, land, segments, say=say)
        found = {}
        for name, path, shift, _ in refs:                    # as below: the next reference only where the ones before found little
            _G['4m'] = main.halve(4) if sp is None else Ref(path, main.t.a * 4, shift)
            sp = sp or [(xy, _G['4m'].t) for xy in on_land(windows(bbox, _G['4m'].t, n, 400), _G['4m'].t, n, land)]; todo = [i for i in range(len(sp)) if got.get(i, 0) < 40]
            def done(r):
                found[(name, r[0])] = r[1]; got[r[0]] = got.get(r[0], 0) + len(r[1])
            size = min(n, *(v // 32 * 32 for v in _G['4m'].g.shape)); _pool(_spot, [job('4m', i, inside(on_grid(*sp[i], _G['4m'].t), _G['4m'], size), size) for i in todo], workers, done)
        P = [p for q in sorted(found) for p in found[q]]
        if len(P) < 100:
            raise RuntimeError(f'too few matches at the 4 m level ({len(P)})')
        P = np.array(P); m = Poly(2).fit(P[:, :2], P[:, 2:4]); _keep(cj, dict(segment=seg, map=m.dump(), pairs=len(P), pieces=pieces))
        say(f'4 m level: {len(P)} pairs from {sum(1 for v in got.values() if v)} of {len(sp)} windows')
    b = (bbox[0] - margin, bbox[1] - margin, bbox[2] + margin, bbox[3] + margin); sp = on_land(windows(b, main.t, n, step), main.t, n, land)
    m, own, nothing = half_sharp(refs, main, sp, m, n, job, f'{work}/half.json', workers, say)
    got = taken_up(wj, refs)
    with open(wj, 'a') as f:
        for j, (name, path, shift, version) in enumerate(refs):
            _G['1m'] = main if j == 0 else Ref(path, main.t.a, shift)
            here = [on_grid(xy, main.t, _G['1m'].t) for xy in sp]
            weak = [i for i in range(len(sp)) if (j == 0 or max(len(got.get((i, q), [])) for q in range(j)) < 40) and (i, name, version) not in nothing]
            todo = [job('1m', i, here[i], n, own.get(i, (0, 0))) for i in weak if (i, j) not in got]
            def done(r):
                i, p = r; q = [[round(v, 2) for v in a[:6]] for a in p]; got[(i, j)] = q
                f.write(json.dumps(dict(window=i, name=name, version=version, pairs=q)) + '\n'); f.flush()
            if todo:
                say(f'1 m level against {name}: {len(todo)} windows'); _pool(_spot, todo, workers, done)
    A = [[*a[:5], i, j, a[5]] for (i, j) in sorted(got) if j < len(refs) for a in got[(i, j)]]
    say(f'1 m level: {len(A)} pairs, {len({i for (i, j), v in got.items() if v})} of {len(sp)} windows matched')
    q = np.array(sp, float); return seg, np.array(A), pieces, np.round((q - q.min(0)) / step).astype(int)

def _same(a):
    x, y, n = a; A, B = _G['editions']; p, q, _ = match.loftr(film.stretch(A[y:y + n, x:x + n]), film.stretch(B[y:y + n, x:x + n]), .5); M, ok = match.agree(p, q, 2)
    return np.median(p[ok] - q[ok], 0).tolist() if M is not None and ok.sum() >= 50 else None

def editions_apart(a, b, bbox, land=None, workers=4, n=640, most=48):
    """Where reference picture a shows things compared with picture b, both on the same grid: (true metres east, north), spread, windows."""
    A, B = Ref(a), Ref(b); sp = on_land(windows(bbox, A.t, n, n), A.t, n, land); sp = [(x, y, n) for x, y in sp if x >= 0 and y >= 0 and x + n <= A.g.shape[1] and y + n <= A.g.shape[0]]; D = []
    if A.t != B.t or A.g.shape != B.g.shape:
        raise ValueError('the two pictures are not on the same grid')
    _G['editions'] = A.g, B.g; _pool(_same, sp[::max(1, math.ceil(len(sp) / most))], workers, lambda r: r and D.append(r)); D = np.array(D) * A.t.a * scale_at((bbox[1] + bbox[3]) / 2) * (1, -1)
    if len(D) < 8:
        raise RuntimeError(f'the shift between the two editions could not be measured (only {len(D)} windows match)')
    m = np.median(D, 0); return m.round(2).tolist(), (1.48 * np.median(np.abs(D - m), 0)).round(2).tolist(), len(D)

def on_grid(xy, t, u):
    """The same corner on another reference's grid."""
    x, y = ~u * (t * xy); return int(round(x)), int(round(y))

def inside(xy, ref, n):
    """Moved, if need be, so that an n x n window lies on the picture."""
    return tuple(min(max(0, v), ref.g.shape[1 - i] - n) for i, v in enumerate(xy))
