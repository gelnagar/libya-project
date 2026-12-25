"""What other parts of the project read: the national registry of scenes, the coverage outlines, and the site's layer list."""
import csv, glob, json, os, subprocess
from . import film, pipeline as pl, region as reg

REG = reg.ROOT + '/archive/imagery/registry.json'

def layers(rid='*'):
    return [json.load(open(p)) for p in sorted(glob.glob(pl.LAY.format(rid, '*')))]

def registry():
    """Every free scene over Libya with what is known and done about it. One entry per scene."""
    S = {}
    for p in sorted(glob.glob(reg.ROOT + '/archive/imagery/catalog/*.json')):
        c = json.load(open(p))
        for s in c['scenes']:
            if s.get('free'):
                S.setdefault(s['entityId'], dict(scene=s['entityId'], collection=s['dataset'], camera=pl.CAMERA.get(s['dataset']), date=s['date'], footprint=s['footprint'], stated_resolution=s['resolution'], bytes=s.get('bytes'), preview=s.get('browse'), state='free to download',
                                                 licence='Public domain (U.S. government work)', source='USGS EarthExplorer (EROS Archive, declassified satellite imagery)', regions=[]))
                if c['region'] != 'libya':
                    S[s['entityId']]['regions'].append(c['region'])
    for p in sorted(glob.glob(reg.ROOT + '/archive/imagery/scenes/*.json')):
        r = json.load(open(p)); e = S.setdefault(r['entityId'], dict(scene=r['entityId'], collection=r['dataset'], date=r['date'], footprint=r['footprint'], regions=[]))
        e.update(state='in the shared cache', original=dict(where=r['cache'], sha256_download=r['archive']['sha256'], files=[dict(name=os.path.basename(s['file']), width=s['width'], height=s['height'], bytes=s['bytes'], sha256=s['sha256']) for s in r['segments']]))
    for l in layers():
        ok = (l.get('checks') or {}).get('passed'); err = (l.get('checks') or {}).get('error_for_readers') or l['stated_error']
        for a in l['alignment']:
            e = S.setdefault(a['scene'], dict(scene=a['scene'], collection=l['collection'], date=l['date'], regions=[])); e['state'] = 'aligned and checked' if ok else 'aligned, ' + (l.get('checks') or {}).get('verdict', 'not yet checked')
            e.setdefault('layers', []).append(dict(layer=l['id'], region=l['region'], native_pixel_m=a['film_pixel_m'], delivered_pixel_m=l['delivered_pixel_m'], crs=l['crs'], map=a['map'], control_points=a['control_squares'], control_file=a['control_file'], checkpoints=a['checkpoint_error'], stated_error=err, judged_on=(l.get('checks') or {}).get('judged_on'),
                                                 coverage_land_km2=l['coverage_land_km2'], bbox=l['bbox'], processing_version=l['processing_version'], tiles=l['tiles'], picture_sha256=l['picture']['sha256'], record=os.path.relpath(pl.LAY.format(l['region'], l['id']), reg.ROOT)))
    for m in json.load(open(reg.ROOT + '/archive/maps/overlays.json')):         # the six Tripoli film layers made with the older method
        f = m.get('source', '').rsplit('frame ', 1)
        if len(f) == 2 and m.get('registration'):
            e = S.setdefault(f[1].strip(), dict(scene=f[1].strip(), collection=None, date=None, regions=[])); g = m['registration']; e['state'] = 'published (older method)'; e['regions'] = sorted(set(e.get('regions', [])) | {'tripoli'})
            e.setdefault('layers', []).append(dict(layer=m['id'], region='tripoli', control_points=g['points'], fitted_error=dict(rmse_m=g['rms_m'], median_m=g['median_m'], p90_m=g['p90_m']), checkpoints=None, note='error measured on the fitted points, not on held-back checkpoints', record='archive/maps/overlays.json'))
    out = sorted(S.values(), key=lambda e: (e.get('date') or '', e['scene']))
    count = {}
    for e in out:
        count[e['state']] = count.get(e['state'], 0) + 1
    reg.write_json(REG, dict(about='Declassified satellite scenes over Libya that are free to download, and what has been done with each. Search it with: python3 -m scripts.imagery registry --near 20.06,32.11 --from 1970 --to 1980', count=len(out), states=count, scenes=out)); return count

def search(near=None, start=None, end=None, collection=None, state=None):
    from shapely.geometry import Point, Polygon
    if not os.path.exists(REG):                              # the search works before anything was exported, too
        registry()
    out = []
    for e in json.load(open(REG))['scenes']:
        d = e.get('date') or ''
        if near and not (e.get('footprint') and Polygon(e['footprint']).contains(Point(*near))) or start and d < start or end and d[:len(end)] > end or collection and e.get('collection') != collection or state and state not in e['state']:
            continue
        out.append(e)
    return out

def outlines(rid):
    L = layers(rid); reg.write_json(f'{reg.ROOT}/archive/imagery/coverage/{rid}.geojson', dict(type='FeatureCollection', features=[dict(type='Feature', geometry=l['coverage'], properties=dict(layer=l['id'], title=l['title'], date=l['date'], native_pixel_m=min(l['film_pixel_m']), delivered_pixel_m=l['delivered_pixel_m'], land_km2=l['coverage_land_km2'],
                  **{'typical_error_m': e['median_m'], 'error_95_percent_m': e['p95_m']}, checked=bool((l.get('checks') or {}).get('passed')))) for l in L for e in [(l.get('checks') or {}).get('error_for_readers') or l['stated_error']]])); return len(L)

def run(r, say=print):
    n = outlines(r['id']); c = registry(); say(f'coverage: {n} layers; registry: {c}')
    out = subprocess.run(['node', 'scripts/build-overlays-index.mjs'], cwd=reg.ROOT, capture_output=True, text=True); say('site layer list:', (out.stdout or out.stderr).strip()[:600])
    if out.returncode:
        raise RuntimeError('the site layer list could not be written')
