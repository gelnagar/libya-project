"""One region from cached scans to checked tiles. Each step writes its result down before the next begins; a step whose inputs have not
changed is not repeated. Only this process writes shared files (manifest, records, tiles); its helpers hand their results back to it."""
import csv, glob, hashlib, json, os, time
import numpy as np
from . import accuracy as acc, align, film, reference, region as reg, tiles

VERSION = 1
MAN = reg.ROOT + '/archive/imagery/manifest/{}.json'
LAY = reg.ROOT + '/archive/imagery/layers/{}/{}.json'
CTL = reg.ROOT + '/archive/imagery/control/{}/{}.csv'
GSD = {'declassii': .6, 'declassiii': .8, 'corona2': 1.8}          # rough metres per film pixel, only to start the search
CAMERA = {'declassii': 'KH-7 GAMBIT', 'declassiii': 'KH-9 HEXAGON', 'corona2': 'CORONA'}
LIMIT = dict(median_m=2.5, p95_m=8.0)                                # a layer worse than this is not exported

def digest(*parts):
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]

class Manifest:
    """archive/imagery/manifest/<region>.json: every task with its inputs, state, output and check."""
    def __init__(self, rid):
        self.path = MAN.format(rid); self.d = json.load(open(self.path)) if os.path.exists(self.path) else dict(region=rid, tasks={})
    def put(self, tid, **kv):
        t = self.d['tasks'].setdefault(tid, {}); t.update(kv, updated=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())); reg.write_json(self.path, self.d); return t
    def run(self, tid, inputs, outputs, fn, force=False, tries=2, **info):
        """fn() unless this task already finished with the same inputs and its outputs are still there."""
        h = digest(inputs, VERSION); t = self.d['tasks'].get(tid, {})
        if not force and t.get('state') == 'done' and t.get('inputs') == h and all(os.path.exists(o) for o in outputs):
            return False
        for k in range(tries):
            t0 = time.time(); self.put(tid, state='running', inputs=h, worker=os.getpid(), attempt=k + 1, version=VERSION, **info)
            try:
                extra = fn() or {}
                self.put(tid, state='done', seconds=round(time.time() - t0, 1), output=[os.path.relpath(o, reg.ROOT) if o.startswith(reg.ROOT) else 'cache:' + os.path.relpath(o, reg.CACHE) for o in outputs], error=None, **extra)
                return True
            except Exception as e:
                self.put(tid, state='failed', seconds=round(time.time() - t0, 1), error=f'{type(e).__name__}: {e}'[:300])
                if k == tries - 1 or isinstance(e, (FileNotFoundError, ValueError, KeyError)):
                    raise

def frame_paths(rec, target=None):
    """{letter: local file} of a frame's scan segments, fetched once from the shared cache and checked against their recorded checksum.
    With target (lon, lat) only the segments near where the place should be on the film; the rest follow if it is not found there."""
    from urllib.request import urlretrieve
    S = [os.path.basename(s['file']) for s in rec['segments']]; keep = range(len(S))
    if target and rec.get('footprint'):
        e = [align.expected(rec['footprint'], *target, q, len(S)) for q in align.TURNS.get(rec['dataset'], align.PAN)]; keep = [i for i in keep if min(abs(i + .5 - x) for x in e) < 1.3] or keep
    os.makedirs(f'{reg.CACHE}/scenes', exist_ok=True)
    for i in keep:
        p = f'{reg.CACHE}/scenes/{S[i]}'
        if not os.path.exists(p):
            urlretrieve(rec['cache'] + S[i], p + '.part')
            if file_sum(p + '.part') != rec['segments'][i]['sha256']:
                os.remove(p + '.part'); raise RuntimeError(f'{S[i]}: the checksum does not match')
            os.replace(p + '.part', p)
    return {S[i][:-4].rsplit('_', 1)[1]: f'{reg.CACHE}/scenes/{S[i]}' for i in keep}

def references(r, lay, done):
    """The main reference edition, then this region's finished layers, nearest in date first (old film resembles old film)."""
    d = int(lay['id'][-7:-3]); near = sorted((l for l in done if l != lay['id']), key=lambda l: abs(int(l[-7:-3]) - d))
    return [(r['reference']['match'], reg.picture(r, r['reference']['match'], 17))] + [(l, f'{reg.CACHE}/work/{r["id"]}/{l}.tif') for l in near]

def fit(r, lay, man, workers, say, force=False):
    """Match, choose the map, hold back checkpoints, write the control file. Returns the frames ready for resampling and the record parts."""
    k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); land = reg.land(r); dem = acc.Terrain(reg.heights(r), r['bbox']); frames, info = [], []
    done = [os.path.basename(p)[:-4] for p in glob.glob(f'{reg.CACHE}/work/{r["id"]}/{r["id"]}-*.tif')] if lay.get('chain', True) else []
    middle = ((r['pilot_bbox'][0] + r['pilot_bbox'][2]) / 2, (r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); refs = references(r, lay, done); ref13 = reg.picture(r, r['reference']['match'], 13, r['bbox'], .05)
    for e in lay['scenes']:
        rec = film.scene_record(e, reg.ROOT + '/archive/imagery/scenes', f'{reg.CACHE}/scenes'); work = f'{reg.CACHE}/work/{r["id"]}/{e}'; keep = f'{work}/pairs.npz'
        def match():
            t0 = time.time(); go = lambda paths: align.fit_frame(paths, r['pilot_bbox'], refs, ref13, GSD[rec['dataset']], work, land, align.TURNS.get(rec['dataset'], align.PAN), rec.get('footprint'), len(rec['segments']), workers, say=say)
            try:
                seg, P = go(frame_paths(rec, middle))
            except align.NotFound:
                seg, P = go(frame_paths(rec))
            finally:                                     # time spent on this frame over all runs, so the reported speed stays honest after a restart
                q = f'{work}/seconds.json'; used = (json.load(open(q)) if os.path.exists(q) else 0) + time.time() - t0; os.makedirs(work, exist_ok=True); json.dump(round(used, 1), open(q, 'w'))
            np.savez_compressed(keep, seg=seg, P=P, names=[n for n, _ in refs]); return dict(pairs=len(P), seconds_all_runs=round(used))
        man.run(f'match:{e}', [r['pilot_bbox'], [n for n, _ in refs], rec['archive']['sha256']], [keep], match, force, layer=lay['id'], extent=r['pilot_bbox'], source=e, priority=lay.get('priority', 1), depends=[f'acquire:{e}'])
        z = np.load(keep, allow_pickle=False); seg, P = str(z['seg']), z['P']; path = f'{reg.CACHE}/scenes/{e}_{seg}.tif'
        C = acc.cells(P, k); ok = acc.neighbours_agree(C, k); C, lost = C[ok], int((~ok).sum()); held = acc.held_back(acc.blocks(C[:, :2], k)); say(f'{e}: {len(P)} matches, {len(C)} squares ({int(held.sum())} held back, {lost} dropped)')
        table, pick = acc.choose(C[~held], k, dem, say=say); m = acc.Map(pick['order'], dem if pick['terrain'] else None, pick['smooth']).fit(C[~held, :2], C[~held, 2:4])
        E = acc.ground_error(m, C[:, :2], C[:, 2:4], k); st = acc.stats(E[held]); say(f'{e}: {m.name}; checkpoints {st}')
        os.makedirs(os.path.dirname(CTL.format(r['id'], e)), exist_ok=True)
        with open(CTL.format(r['id'], e), 'w', newline='') as f:
            w = csv.writer(f); w.writerow(['lon', 'lat', 'film_x', 'film_y', 'matches', 'role', 'error_east_m', 'error_north_m'])
            for c, h, q in zip(C, held, E):
                w.writerow([*(f'{v:.6f}' for v in reference.lonlat(c[0], c[1])), round(c[2], 1), round(c[3], 1), int(c[4]), 'checkpoint' if h else 'control', *(round(float(v), 2) for v in q)])
        t, b, agree = film.frame_edges(path); W, H = film.size(path); g = 1 / acc.film_scale(m, C[:, :2], k)
        frames.append(dict(path=path, map=m, size=(W, H), edges=(t, b), trim=lay.get('trim', 200)))
        info.append(dict(scene=e, segment=os.path.basename(path), film_pixel_m=round(g, 3), matches=len(P), control_squares=int((~held).sum()), checkpoints=int(held.sum()), dropped=lost,
                         map=m.name, coefficients=dict(centre=m.c.round(3).tolist(), scale=m.s.round(3).tolist(), height0=round(m.h0, 2), film_xy=np.round(m.k, 4).tolist()), compared=[dict(**a, **{q: v for q, v in s.items() if q in ('rmse_m', 'median_m', 'p95_m')}) for a, s in table],
                         checkpoint_error=st, fitted_error=acc.stats(E[~held]), control_file=os.path.relpath(CTL.format(r['id'], e), reg.ROOT), matched_against=[str(n) for n in z['names']], frame_edge_agreement=agree))
    return frames, info, k, land

def even_tones(frames, bbox, k):
    """Two frames of one pass: bring the second to the first's tones with one straight line, from the ground both show."""
    a = frames[0]; G = np.array([reference.merc(x, y) for x in np.linspace(bbox[0], bbox[2], 50) for y in np.linspace(bbox[1], bbox[3], 200)])
    def sample(f, G):
        v = np.full(len(G), np.nan)
        for i, (x, y) in enumerate(f['map'](G)):
            if 60 < x < f['size'][0] - 60 and f['edges'][0][1] + f['edges'][0][0] * x + f['trim'] < y < f['edges'][1][1] + f['edges'][1][0] * x - f['trim']:
                v[i] = film.read(f['path'], int(x) - 24, int(y) - 24, 48, 48).mean()
        return v
    A = sample(a, G)
    for f in frames[1:]:
        B = sample(f, G); ok = np.isfinite(A) & np.isfinite(B) & (A > 20) & (B > 20); f['overlap_points'] = int(ok.sum())
        if ok.sum() >= 12:
            f['gain'] = float(np.std(A[ok]) / max(1e-3, np.std(B[ok]))); f['offset'] = float(np.median(A[ok]) - f['gain'] * np.median(B[ok]))

def coverage(tif, land, lat):
    """Outline of what the picture shows, and its area in all and on dry land (km2)."""
    import rasterio, rasterio.features
    from rasterio.enums import Resampling
    from rasterio.transform import Affine
    from shapely.geometry import mapping, shape
    from shapely.ops import transform, unary_union
    with rasterio.open(tif) as d:
        s = 16; a = d.read(2, out_shape=(d.height // s, d.width // s), resampling=Resampling.average); t = d.transform * Affine.scale(s)
    g = unary_union([shape(q) for q, v in rasterio.features.shapes((a > 127).astype(np.uint8), transform=t) if v == 1]).simplify(t.a)
    g = transform(lambda x, y: (np.degrees(np.asarray(x) / reference.R), np.degrees(np.arctan(np.sinh(np.asarray(y) / reference.R)))), g)
    return g, round(reg.km2(g, lat), 2), round(reg.km2(g.intersection(land), lat), 2)

def build(r, lay, man, workers=4, force=False, say=print):
    """Film to finished tiles for one layer."""
    from shapely.geometry import mapping
    frames, info, k, land = fit(r, lay, man, workers, say, force); b = r['pilot_bbox']; lat = (b[1] + b[3]) / 2; level = lay.get('level', 16); tif = f'{reg.CACHE}/work/{r["id"]}/{lay["id"]}.tif'; folder = f'{reg.ROOT}/public/maps/{lay["id"]}'
    recs = [film.scene_record(e, reg.ROOT + '/archive/imagery/scenes', f'{reg.CACHE}/scenes') for e in lay['scenes']]; shift = r['reference'].get('offset_m', [0, 0]); out = {}
    def pic():
        if len(frames) > 1:
            even_tones(frames, b, k)
        t = tiles.tone(frames, b, land); tiles.picture(frames, b, level, tif, t, (shift[0] / k, shift[1] / k), workers); out.update(tone=[round(v, 1) for v in t], joins=[{q: round(f[q], 3) for q in ('gain', 'offset', 'overlap_points') if q in f} for f in frames[1:]])
        g, all_, dry = coverage(tif, land, lat); reg.write_json(tif[:-4] + '.json', dict(out, coverage=mapping(g), km2=all_, land_km2=dry)); return dict(km2=dry)
    man.run(f'picture:{lay["id"]}', [[i['coefficients'] for i in info], [i['map'] for i in info], b, level, shift, lay.get('trim', 200)], [tif, tif[:-4] + '.json'], pic, force, layer=lay['id'], depends=[f'match:{e}' for e in lay['scenes']])
    side = json.load(open(tif[:-4] + '.json')); levels = list(range(12, level + 1)); idx = {}
    def cut():
        x = tiles.cut(tif, folder, levels, 80); reg.write_json(folder + '/index.json', x); fs = glob.glob(folder + '/*/*/*.webp'); return dict(files=len(fs), bytes=sum(map(os.path.getsize, fs)))
    man.run(f'tiles:{lay["id"]}', [file_sum(tif), levels, 80, tiles.VERSION], [folder + '/index.json'], cut, force, layer=lay['id'], depends=[f'picture:{lay["id"]}'])
    t = man.d['tasks'][f'tiles:{lay["id"]}']; res = 2 * reference.HALF / 2 ** level / tiles.TILE * k
    rec = dict(id=lay['id'], region=r['id'], title=lay['title'], date=recs[0]['date'], camera=CAMERA[recs[0]['dataset']], collection=recs[0]['dataset'], mission=recs[0].get('mission'), scenes=lay['scenes'], stated_resolution=recs[0]['resolution'],
               film_pixel_m=[i['film_pixel_m'] for i in info], delivered_pixel_m=round(res, 3), crs='EPSG:3857', bbox=b, coverage_km2=side['km2'], coverage_land_km2=side['land_km2'], coverage=side['coverage'], alignment=info, tone=side['tone'], joins=side['joins'],
               reference=dict(r['reference']), terrain='Copernicus GLO-30 (smoothed to about 90 m)', levels=[min(levels), max(levels)], tiles=dict(path=f'maps/{lay["id"]}', files=t['files'], bytes=t['bytes'], version=tiles.VERSION),
               picture=dict(sha256=file_sum(tif), bytes=os.path.getsize(tif)), processing_version=VERSION, licence=recs[0]['licence'], source=recs[0]['source'], scan_sha256={q['entityId']: q['archive']['sha256'] for q in recs})
    old = json.load(open(LAY.format(r['id'], lay['id']))) if os.path.exists(LAY.format(r['id'], lay['id'])) else {}
    if old.get('checks') and old['checks'].get('picture_sha256') == rec['picture']['sha256']:
        rec['checks'] = old['checks']                     # checks belong to one exact picture: a changed picture has to be checked again
    reg.write_json(LAY.format(r['id'], lay['id']), rec); return rec

def file_sum(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        while (b := f.read(1 << 22)):
            h.update(b)
    return h.hexdigest()
