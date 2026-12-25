"""From aligned film to one lossless picture on the web-map grid, and from that to 512-pixel WebP tiles.
The film is resampled once, straight from the original scan pixels to the final grid. Nothing is sharpened, filled in or invented:
where there is no film the picture is transparent and no tile is written."""
import json, math, os, shutil
import numpy as np
from . import align, film, reference

TILE = 512
VERSION = 1

def level_grid(bbox, level):
    """(first column, first row, columns, rows, transform) of the 512-pixel tiles of a level that touch bbox."""
    from rasterio.transform import from_origin
    a, b, c, d = reference.tile_range(bbox, level); s = 2 * reference.HALF / 2 ** level / TILE
    return a, b, c - a + 1, d - b + 1, from_origin(a * TILE * s - reference.HALF, reference.HALF - b * TILE * s, s, s)

_W = {}

def _block(a):
    import cv2
    x, y, n = a; F, t, bbox, shift = _W['frames'], _W['t'], _W['bbox'], _W['shift']; from affine import Affine
    tt = t * Affine.translation(x, y); out = np.zeros((n, n), np.float32); far = np.full((n, n), -1.0, np.float32)
    s = 16; gx, gy = np.meshgrid(np.arange(0, n + s, s) + .5, np.arange(0, n + s, s) + .5); iy, ix = np.mgrid[0:n, 0:n].astype(np.float32)
    G = np.stack([tt.a * gx.ravel() + tt.c + shift[0], tt.e * gy.ravel() + tt.f + shift[1]], 1)
    for f in F:
        P = f['map'](G); W, H = f['size']; (s1, y1), (s2, y2) = f['edges']
        d = np.minimum(P[:, 1] - (y1 + s1 * P[:, 0]), (y2 + s2 * P[:, 0]) - P[:, 1]) - f['trim']; d = np.minimum(d, np.minimum(P[:, 0], f.get('x_max', W) - P[:, 0]))
        if d.max() <= 0:
            continue
        up = lambda v: align.enlarge(v.reshape(gx.shape), n, n, s)
        D = up(d); fx, fy = up(P[:, 0]), up(P[:, 1]); x0, y0 = int(fx.min()) - 4, int(fy.min()) - 4
        r = film.read(f['path'], x0, y0, int(fx.max()) - x0 + 8, int(fy.max()) - y0 + 8).astype(np.float32)
        v = cv2.remap(r, (fx - x0 - .5).astype(np.float32), (fy - y0 - .5).astype(np.float32), cv2.INTER_CUBIC) * f.get('gain', 1.0) + f.get('offset', 0.0)
        m = (D > 0) & (D > far); out[m] = v[m]; far[m] = D[m]
    X = tt.a * (ix + .5) + tt.c; Y = tt.e * (iy + .5) + tt.f; (bx0, by0), (bx1, by1) = reference.merc(*bbox[:2]), reference.merc(*bbox[2:])
    ok = (far > 0) & (X >= bx0) & (X <= bx1) & (Y >= by0) & (Y <= by1); lo, hi = _W['tone']
    return x, y, np.where(ok, np.clip((out - lo) / (hi - lo) * 247 + 5, 1, 255), 0).astype(np.uint8), (ok * 255).astype(np.uint8)

def tone(frames, bbox, land=None, lo=.4, hi=99.6):
    """Film levels to be shown as near-black and near-white: one straight stretch for the whole layer, from the land part only."""
    from shapely.geometry import Point
    g = [(x, y) for x in np.linspace(bbox[0], bbox[2], 40) for y in np.linspace(bbox[1], bbox[3], 80)]
    if land is not None:
        g = [p for p in g if land.contains(Point(p))]
    G = np.array([reference.merc(*p) for p in g]); v = []
    for f in frames[:1]:
        for x, y in f['map'](G):
            if 100 < x < f['size'][0] - 100 and f['edges'][0][1] + 400 < y < f['edges'][1][1] - 400:
                v.append(film.read(f['path'], int(x) - 16, int(y) - 16, 32, 32).ravel())
    return tuple(float(q) for q in np.percentile(np.concatenate(v), (lo, hi)))

def picture(frames, bbox, level, out, tones, shift=(0.0, 0.0), workers=4, block=1024):
    """Write the aligned layer as a lossless tiled GeoTIFF (grey + alpha, EPSG:3857) whose pixels are the tiles' pixels at that level."""
    import multiprocessing as mp, rasterio
    a, b, nx, ny, t = level_grid(bbox, level); _W.update(frames=frames, t=t, bbox=bbox, shift=shift, tone=tones)
    jobs = [(x, y, block) for y in range(0, ny * TILE, block) for x in range(0, nx * TILE, block)]; tmp = out + '.part.tif'
    with rasterio.open(tmp, 'w', driver='GTiff', width=nx * TILE, height=ny * TILE, count=2, dtype='uint8', crs='EPSG:3857', transform=t, compress='deflate', predictor=2,
                       tiled=True, blockxsize=512, blockysize=512, interleave='band', BIGTIFF='IF_SAFER') as d:
        from rasterio.enums import ColorInterp
        from rasterio.windows import Window
        d.colorinterp = [ColorInterp.gray, ColorInterp.alpha]
        with mp.get_context('fork').Pool(workers) as p:
            for x, y, v, m in p.imap_unordered(_block, jobs):
                w, h = min(block, nx * TILE - x), min(block, ny * TILE - y)
                d.write(v[:h, :w], 1, window=Window(x, y, w, h)); d.write(m[:h, :w], 2, window=Window(x, y, w, h))
    os.replace(tmp, out)

def join(folder, out):
    """The sharpest level of a finished set of tiles as one picture (grey + alpha), for machines that do not have the lossless one."""
    import cv2, rasterio
    from rasterio.transform import from_origin
    if not os.path.exists(out):
        I = json.load(open(folder + '/index.json')); z = max(I, key=int); T = [(int(x), y) for x, R in I[z].items() for a, b in R for y in range(a, b + 1)]
        x0, y0 = min(t[0] for t in T), min(t[1] for t in T); nx, ny = max(t[0] for t in T) - x0 + 1, max(t[1] for t in T) - y0 + 1; s = 2 * reference.HALF / 2 ** int(z) / TILE; A = np.zeros((2, ny * TILE, nx * TILE), np.uint8)
        for x, y in T:
            v = cv2.imread(f'{folder}/{z}/{x}/{y}.webp', cv2.IMREAD_UNCHANGED); w = (slice((y - y0) * TILE, (y - y0 + 1) * TILE), slice((x - x0) * TILE, (x - x0 + 1) * TILE)); A[0][w] = v[:, :, 0]; A[1][w] = v[:, :, 3] if v.shape[2] == 4 else 255
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with rasterio.open(out + '.part', 'w', driver='GTiff', width=nx * TILE, height=ny * TILE, count=2, dtype='uint8', crs='EPSG:3857', transform=from_origin(x0 * TILE * s - reference.HALF, reference.HALF - y0 * TILE * s, s, s), compress='deflate', tiled=True) as d:
            d.write(A)
        os.replace(out + '.part', out)
    return out

def cut(src, folder, levels, quality=80):
    """Cut every level from the lossless picture (each tile is encoded once). Fully empty tiles are not written.
    Written to a side folder and swapped in only when complete. Returns {level: {column: [[first row, last row], ...]}}."""
    import cv2, rasterio
    with rasterio.open(src) as d:
        g, a = d.read(1).astype(np.float32), d.read(2).astype(np.float32) / 255; t = d.transform; top = round(math.log2(2 * reference.HALF / TILE / t.a))
    x0, y0 = round((t.c + reference.HALF) / (t.a * TILE)), round((reference.HALF - t.f) / (t.a * TILE)); side = folder.rstrip('/') + '.new'; shutil.rmtree(side, ignore_errors=True); idx = {}
    g = g * a
    for z in range(top, min(levels) - 1, -1):
        if z < top:                                         # halve: average of the parts that hold picture
            px, py = x0 % 2, y0 % 2; pad = lambda v: np.pad(v, ((py * TILE, 0), (px * TILE, 0)))
            g, a = pad(g), pad(a); g, a = [np.pad(v, ((0, -v.shape[0] % (2 * TILE)), (0, -v.shape[1] % (2 * TILE)))) for v in (g, a)]
            g, a = [cv2.resize(v, (v.shape[1] // 2, v.shape[0] // 2), interpolation=cv2.INTER_AREA) for v in (g, a)]; x0, y0 = x0 // 2, y0 // 2
        if z not in levels:
            continue
        cols = {}
        for j in range(g.shape[0] // TILE):
            for i in range(g.shape[1] // TILE):
                s = np.s_[j * TILE:(j + 1) * TILE, i * TILE:(i + 1) * TILE]; al = a[s]
                if al.max() < .02:
                    continue
                v = np.clip(g[s] / np.maximum(al, 1e-3), 0, 255).astype(np.uint8); al8 = (al * 255 + .5).astype(np.uint8)
                im = cv2.merge([v, v, v]) if al8.min() == 255 else cv2.merge([v, v, v, al8]); p = f'{side}/{z}/{x0 + i}'; os.makedirs(p, exist_ok=True)
                if not cv2.imwrite(f'{p}/{y0 + j}.webp', im, [cv2.IMWRITE_WEBP_QUALITY, quality]):
                    raise RuntimeError('a tile could not be written')
                cols.setdefault(x0 + i, []).append(y0 + j)
        idx[z] = {x: runs(r) for x, r in sorted(cols.items())}
    if not idx or not idx[max(idx)]:
        shutil.rmtree(side, ignore_errors=True); raise RuntimeError('no tiles came out: the old ones are left in place')
    old = folder.rstrip('/') + '.old'; shutil.rmtree(old, ignore_errors=True)
    if os.path.exists(folder):
        os.rename(folder, old)
    os.rename(side, folder.rstrip('/')); shutil.rmtree(old, ignore_errors=True)
    return idx

def runs(rows):
    out = []
    for r in sorted(rows):
        if out and out[-1][1] == r - 1:
            out[-1][1] = r
        else:
            out.append([r, r])
    return out
