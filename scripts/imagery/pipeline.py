"""One region from cached scans to checked tiles. Each step writes its result down before the next begins; a step whose inputs have not
changed is not repeated. Only this process writes shared files (manifest, records, tiles); its helpers hand their results back to it."""
import csv, glob, hashlib, json, os, shutil, time
import numpy as np
from . import accuracy as acc, align, film, reference, region as reg, tiles

VERSION = 4            # raise it when the same inputs would now give another result
MATCHING = 3           # the same for the matching alone, which takes most of the time and is kept longer
MAN = reg.ROOT + '/archive/imagery/manifest/{}.json'
LAY = reg.ROOT + '/archive/imagery/layers/{}/{}.json'
CTL = reg.ROOT + '/archive/imagery/control/{}/{}.csv'
GSD = {'declassii': .72, 'declassiii': .8, 'corona2': 1.8}          # rough metres per film pixel, only to start the search
CAMERA = {'declassii': 'KH-7 GAMBIT', 'declassiii': 'KH-9 HEXAGON', 'corona2': 'CORONA'}
LIMIT = dict(median_m=2.5, p95_m=8.0)                                # a layer whose stated error is worse than this is not offered
STRIP = {'declassii'}                                                # cameras that expose line by line along the film as the satellite moves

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

def limits(r):
    """The project's limits, or a region's own where those are stricter; never looser ones."""
    return {**LIMIT, **{k: min(v, LIMIT[k]) for k, v in r.get('limits', {}).items()}}

def within(rec, lim):
    e = rec.get('stated_error') or {}; return e.get('median_m', 99) <= lim['median_m'] and e.get('p95_m', 99) <= lim['p95_m']

def finished(r):
    """The region's finished layers that may stand in as references - error within the limits, no failed check: {id: (picture, version)}.
    The lossless picture where this machine has it, else one put together from the published tiles."""
    out = {}
    for l in (l['id'] for l in r['layers']):
        p, t, q = f'{reg.CACHE}/work/{r["id"]}/{l}.tif', f'{reg.ROOT}/public/maps/{l}', LAY.format(r['id'], l); rec = json.load(open(q)) if os.path.exists(q) else {}
        if rec and within(rec, limits(r)) and (rec.get('checks') or {}).get('passed', True):
            v = rec['picture']['sha256'][:12]
            if os.path.exists(p) and picture_sum(p)[:12] == v:
                out[l] = p, v
            elif os.path.exists(t + '/index.json'):
                out[l] = tiles.join(t, f'{p[:-4]}-{v}-from-tiles.tif'), v
    return out

def offset(r, workers=4, say=print):
    """The film is lined up with one edition of the reference picture and shown over another. How far the two lie apart is measured here,
    once per place, and kept in the region file; a place without this figure is never processed."""
    q = r['reference']
    if q.get('offset_m') is None:
        q['offset_m'], q['offset_spread_m'], q['offset_windows'] = align.editions_apart(reg.picture(r, q['match'], 17), reg.picture(r, q['site'], 17), r['pilot_bbox'], reg.land(r), workers); reg.save(r)
        say(f"{q['match']} shows things {q['offset_m'][0]:+.1f} m east and {q['offset_m'][1]:+.1f} m north of where {q['site']} has them ({q['offset_windows']} windows, spread {q['offset_spread_m']}); taken out of every layer")
    return q['offset_m']

def references(r, lay, done, k):
    """The main reference edition, then this region's finished layers, nearest in date first (old film resembles old film). Finished
    layers lie on today's edition, so the known offset is put back when one of them stands in for the main reference. A layer that was
    itself lined up with the help of this one is left out: two pictures must not vouch for each other."""
    def helped(l, seen=()):
        p = LAY.format(r['id'], l); by = {n for a in json.load(open(p))['alignment'] for n in a['matched_against']} if os.path.exists(p) else set()
        return lay['id'] in by or any(helped(n, (*seen, l)) for n in by if n in done and n not in seen)
    d = int(lay['id'][-7:-3]); near = sorted((l for l in done if l != lay['id'] and not helped(l)), key=lambda l: abs(int(l[-7:-3]) - d)); o = r['reference']['offset_m']
    return [(r['reference']['match'], reg.picture(r, r['reference']['match'], 17), (0.0, 0.0), '')] + [(l, done[l][0], (o[0] / k, o[1] / k), done[l][1]) for l in near]

def fit(r, lay, man, workers, say, force=False):
    """Match, choose the map, hold back checkpoints, write the control file. Returns the frames ready for resampling and the record parts."""
    k = align.scale_at((r['pilot_bbox'][1] + r['pilot_bbox'][3]) / 2); land = reg.land(r); dem = acc.Terrain(reg.heights(r), r['bbox']); frames, info = [], []
    done = finished(r) if lay.get('chain', True) else {}
    refs = references(r, lay, done, k); ref13 = reg.picture(r, r['reference']['match'], 13, r['bbox'], .05)
    for e in lay['scenes']:
        rec = film.scene_record(e, reg.ROOT + '/archive/imagery/scenes', f'{reg.CACHE}/scenes'); work = f'{reg.CACHE}/work/{r["id"]}/{e}-{digest(r["pilot_bbox"], r["reference"]["match"], MATCHING)[:8]}'; keep = f'{work}/pairs.npz'
        def match():
            if force:
                shutil.rmtree(work, ignore_errors=True)
            t0 = time.time(); go = lambda paths: align.fit_frame(paths, r['pilot_bbox'], refs, ref13, GSD[rec['dataset']], work, land, align.TURNS.get(rec['dataset'], align.PAN), rec.get('footprint'), len(rec['segments']), workers, say=say)
            try:
                seg, P, more, spots = go(frame_paths(rec, align.aim(r['pilot_bbox'], rec.get('footprint'))))
            except align.NotFound:
                seg, P, more, spots = go(frame_paths(rec))
            finally:                                     # time spent on this frame over all runs, so the reported speed stays honest after a restart
                q = f'{work}/seconds.json'; used = (json.load(open(q)) if os.path.exists(q) else 0) + time.time() - t0; os.makedirs(work, exist_ok=True); json.dump(round(used, 1), open(q, 'w'))
            np.savez_compressed(keep, seg=seg, P=P, names=[q[0] for q in refs], pieces=json.dumps(more), spots=spots); return dict(pairs=len(P), seconds_all_runs=round(used))
        man.run(f'match:{e}', [r['pilot_bbox'], [[q[0], q[3]] for q in refs], rec['archive']['sha256'], MATCHING], [keep], match, force, layer=lay['id'], extent=r['pilot_bbox'], source=e, priority=lay.get('priority', 1), depends=[f'acquire:{e}'])
        z = np.load(keep, allow_pickle=False); seg, P, spots, names = str(z['seg']), z['P'], z['spots'], [str(n) for n in z['names']]; piece = lambda s: film.segment_path(rec, f'{e}_{s}.tif', f'{reg.CACHE}/scenes'); path = piece(seg); more = json.loads(str(z['pieces']))
        wet = ~acc.dry(P[:, 7]); P = P[~wet]; good = acc.strong(P); C = acc.cells(P[good], k); held = acc.pattern(spots[C[:, 5].astype(int)]) == 0; n = lambda c: len(set(c[:, 5])); weak = len({tuple(q) for q in P[~good][:, 5:7]})
        say(f'{e}: {len(P)} matches, {int(wet.sum())} more on water left out; {weak} windows too weak to count; {len(C)} squares in {n(C)} windows, {int(held.sum())} squares in {n(C[held])} windows held back')
        if n(C[held]) < 4 or n(C) < 15:
            raise RuntimeError(f'too little evidence to line this frame up and to check it ({n(C)} windows, {n(C[held])} of them held back)')
        table, pick = acc.choose(C[~held], k, spots, dem, rec['dataset'] in STRIP, say=say); own = lambda l: json.load(open(LAY.format(r['id'], l)))['stated_error']
        m, sets, used, E, left, err = acc.judge(C, k, spots, pick, dem, names, own); say(f"{e}: {m.name}; held back {err['checkpoint_error']}"); say(f"   every window in turn {err['every_window_in_turn']}; stated {err['stated_error']}")
        os.makedirs(os.path.dirname(CTL.format(r['id'], e)), exist_ok=True)
        with open(CTL.format(r['id'], e), 'w', newline='') as f:
            w = csv.writer(f); w.writerow(['lon', 'lat', 'film_x', 'film_y', 'matches', 'window', 'compared_with', 'set', 'in_picture_map', 'error_east_m', 'error_north_m', 'left_east_m', 'left_north_m'])
            for c, s, u, q, g in zip(C, sets, used, E, left):        # set 0 was held back; error: from a map that never saw the point's window; left: in the map the picture is made with
                w.writerow([*(f'{v:.6f}' for v in reference.lonlat(c[0], c[1])), round(c[2], 1), round(c[3], 1), int(c[4]), int(c[5]), names[int(c[6])], int(s), int(u), *(round(float(v), 2) for v in (*q, *g))])
        t, b, agree = film.frame_edges(path); W, H = film.size(path); g = 1 / acc.film_scale(m, C[:, :2], k)
        frames.append(dict(path=path, map=m, size=(W, H), edges=(t, b), trim=lay.get('trim', 200)))
        for s, q in more.items():                            # the same film on the next scan piece: the same map, other pixel numbers
            t, b, _ = film.frame_edges(piece(s)); frames.append(dict(path=piece(s), map=align.On(m, align.inverse(q['matrix'])), size=film.size(piece(s)), edges=(t, b), trim=lay.get('trim', 200)))
        info.append(dict(scene=e, segment=os.path.basename(path), joined=[dict(segment=f'{e}_{s}.tif', **q) for s, q in more.items()], film_pixel_m=round(g, 3), matches=int(good.sum()), matches_on_water=int(wet.sum()), control_squares=int(used.sum()), checkpoints=int(held.sum()), dropped=int((~used).sum()), windows=n(C), windows_held_back=n(C[held]), windows_too_weak=weak,
                         map=m.name, coefficients=dict(centre=m.c.round(3).tolist(), scale=m.s.round(3).tolist(), height0=round(m.h0, 2), film_xy=np.round(m.k, 4).tolist(), **(dict(shift_along_strip=[[round(float(x)), *np.round(m.line(np.array([[(x - m.t0) / m.ts]]))[0], 2).tolist()] for x in np.linspace(C[:, 2].min(), C[:, 2].max(), 40)]) if m.line is not None else {})), compared=[dict(**a, **{q: v for q, v in s.items() if q in ('rmse_m', 'median_m', 'p95_m')}) for a, s in table],
                         **err, control_file=os.path.relpath(CTL.format(r['id'], e), reg.ROOT), matched_against=names, frame_edge_agreement=agree))
    return frames, info, k, land

def even_tones(frames, bbox, k):
    """Several scans in one layer: bring each to the tones of the ones before it with one straight line, from the ground both show."""
    G = np.array([reference.merc(x, y) for x in np.linspace(bbox[0], bbox[2], 50) for y in np.linspace(bbox[1], bbox[3], 200)])
    def sample(f, G):
        v = np.full(len(G), np.nan)
        for i, (x, y) in enumerate(f['map'](G)):
            if 60 < x < f['size'][0] - 60 and f['edges'][0][1] + f['edges'][0][0] * x + f['trim'] < y < f['edges'][1][1] + f['edges'][1][0] * x - f['trim']:
                v[i] = film.read(f['path'], int(x) - 24, int(y) - 24, 48, 48).mean()
        return v
    A = sample(frames[0], G)
    for f in frames[1:]:
        B = sample(f, G); ok = np.isfinite(A) & np.isfinite(B) & (A > 20) & (B > 20); f['overlap_points'] = int(ok.sum())
        if ok.sum() >= 12:
            f['gain'] = float(np.std(A[ok]) / max(1e-3, np.std(B[ok]))); f['offset'] = float(np.median(A[ok]) - f['gain'] * np.median(B[ok])); B = B * f['gain'] + f['offset']
        A = np.where(np.isfinite(A), A, B)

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
    shift = offset(r, workers, say); frames, info, k, land = fit(r, lay, man, workers, say, force); b = r['pilot_bbox']; lat = (b[1] + b[3]) / 2; level = lay.get('level', 16); tif = f'{reg.CACHE}/work/{r["id"]}/{lay["id"]}.tif'; folder = f'{reg.ROOT}/public/maps/{lay["id"]}'
    recs = [film.scene_record(e, reg.ROOT + '/archive/imagery/scenes', f'{reg.CACHE}/scenes') for e in lay['scenes']]; out = {}
    def pic():
        if len(frames) > 1:
            even_tones(frames, b, k)
        t = tiles.tone(frames, b, land); tiles.picture(frames, b, level, tif, t, (shift[0] / k, shift[1] / k), workers); out.update(tone=[round(v, 1) for v in t], joins=[{q: round(f[q], 3) for q in ('gain', 'offset', 'overlap_points') if q in f} for f in frames[1:]])
        g, all_, dry = coverage(tif, land, lat); reg.write_json(tif[:-4] + '.json', dict(out, coverage=mapping(g), km2=all_, land_km2=dry)); return dict(km2=dry)
    man.run(f'picture:{lay["id"]}', [[i['coefficients'] for i in info], [i['map'] for i in info], b, level, shift, lay.get('trim', 200), *[i['joined'] for i in info if i['joined']]], [tif, tif[:-4] + '.json'], pic, force, layer=lay['id'], depends=[f'match:{e}' for e in lay['scenes']])
    side = json.load(open(tif[:-4] + '.json')); levels = list(range(12, level + 1)); idx = {}
    def cut():
        x = tiles.cut(tif, folder, levels, 80); reg.write_json(folder + '/index.json', x); fs = glob.glob(folder + '/*/*/*.webp'); return dict(files=len(fs), bytes=sum(map(os.path.getsize, fs)))
    man.run(f'tiles:{lay["id"]}', [picture_sum(tif), levels, 80, tiles.VERSION], [folder + '/index.json'], cut, force, layer=lay['id'], depends=[f'picture:{lay["id"]}'])
    t = man.d['tasks'][f'tiles:{lay["id"]}']; res = 2 * reference.HALF / 2 ** level / tiles.TILE * k
    rec = dict(id=lay['id'], region=r['id'], title=lay['title'], date=recs[0]['date'], camera=CAMERA[recs[0]['dataset']], collection=recs[0]['dataset'], mission=recs[0].get('mission'), scenes=lay['scenes'], stated_resolution=recs[0]['resolution'],
               film_pixel_m=[i['film_pixel_m'] for i in info], delivered_pixel_m=round(res, 3), crs='EPSG:3857', bbox=b, coverage_km2=side['km2'], coverage_land_km2=side['land_km2'], coverage=side['coverage'], stated_error={q: max(i['stated_error'][q] for i in info) for q in ('median_m', 'p95_m', 'rmse_m')}, alignment=info, tone=side['tone'], joins=side['joins'],
               reference=dict(r['reference']), terrain='Copernicus GLO-30 (smoothed to about 90 m)', levels=[min(levels), max(levels)], tiles=dict(path=f'maps/{lay["id"]}', files=t['files'], bytes=t['bytes'], version=tiles.VERSION),
               picture=dict(sha256=picture_sum(tif), bytes=os.path.getsize(tif)), processing_version=VERSION, licence=recs[0]['licence'], source=recs[0]['source'], scan_sha256={q['entityId']: q['archive']['sha256'] for q in recs})
    old = json.load(open(LAY.format(r['id'], lay['id']))) if os.path.exists(LAY.format(r['id'], lay['id'])) else {}
    if old.get('checks') and old['checks'].get('picture_sha256') == rec['picture']['sha256']:
        rec['checks'] = old['checks']                     # checks belong to one exact picture: a changed picture has to be checked again
    reg.write_json(LAY.format(r['id'], lay['id']), rec); return rec

def picture_sum(p):
    """Checksum of the picture itself (grid, size, pixels), not of the file, which differs with the order in which its blocks were written."""
    import rasterio
    from rasterio.windows import Window
    with rasterio.open(p) as d:
        h = hashlib.sha256(json.dumps([list(d.transform)[:6], d.width, d.height, d.count]).encode())
        for y in range(0, d.height, 512):
            h.update(d.read(window=Window(0, y, d.width, min(512, d.height - y))).tobytes())
    return h.hexdigest()

def file_sum(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        while (b := f.read(1 << 22)):
            h.update(b)
    return h.hexdigest()
