"""Search the declassified film (CORONA/ARGON/LANYARD, GAMBIT, HEXAGON) over a region and record which frames are scanned and free.
  python3 -m scripts.imagery.discover --region benghazi
Writes archive/imagery/catalog/<region>.json. Orders and downloads nothing."""
import argparse, collections, datetime, json, os, sys
from .usgs_api import Client

DATASETS = ('corona2', 'declassii', 'declassiii')
HERE = 'archive/imagery'

def row(ds, s, opts):
    md = {m.get('fieldName'): m.get('value') for m in s.get('metadata') or []}
    ok = [o for o in opts if o.get('available')]
    return {'dataset': ds, 'entityId': s['entityId'], 'date': ((s.get('temporalCoverage') or {}).get('startDate') or '')[:10],
            'camera': md.get('Camera Type') or md.get('Camera'), 'resolution': md.get('Camera Resolution') or md.get('Resolution'), 'mission': md.get('Mission'),
            'free': bool(ok), 'bytes': max([o.get('filesize') or 0 for o in ok], default=0),
            'footprint': ((s.get('spatialCoverage') or {}).get('coordinates') or [[]])[0],
            'browse': next((b.get('browsePath') for b in s.get('browse') or []), None)}

def discover(region, client):
    out, errors = [], []
    for ds in DATASETS:
        try:
            scenes = {s['entityId']: s for s in client.scenes(ds, region['bbox'])}
            opts = client.options(ds, list(scenes))
            out += [row(ds, s, opts.get(i, [])) for i, s in scenes.items()]
        except Exception as e:
            errors.append(f'{ds}: {client.scrub(e)}'); p = f'{HERE}/catalog/{region["id"]}.json'
            if os.path.exists(p):                            # a failed search must not empty the list: what was known stays
                out += [s for s in json.load(open(p))['scenes'] if s['dataset'] == ds]
    return sorted(out, key=lambda r: (r['date'], r['entityId'])), errors

def main(regions=None):
    if regions is None:
        ap = argparse.ArgumentParser(); ap.add_argument('--region', required=True, action='append'); regions = ap.parse_args().region
    bad = 0
    for rid in regions:
        region = json.load(open(f'{HERE}/regions/{rid}.json'))
        with Client() as c:
            rows, errors = discover(region, c)
            n = c.requests
        free = [r for r in rows if r['free']]
        count = collections.Counter(f"{r['dataset']} {'free' if r['free'] else 'not scanned'}" for r in rows)
        # a whole-country list keeps the free frames only: the rest runs to thousands and cannot be downloaded
        keep = free if rid == 'libya' else rows
        os.makedirs(f'{HERE}/catalog', exist_ok=True)
        with open(f'{HERE}/catalog/{rid}.json', 'w') as f:
            f.write(json.dumps({'region': rid, 'bbox': region['bbox'], 'checked': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
                                'requests': n, 'counts': dict(count), 'errors': errors})[:-1] + ', "scenes": [\n' + ',\n'.join(json.dumps(r) for r in keep) + '\n]}\n')
        print(rid, dict(count), 'requests', n, 'errors', errors); bad += len(errors)
        for r in free[:80]:
            print(' ', r['dataset'], r['date'], r['entityId'], r['camera'], r['resolution'], round(r['bytes'] / 1e9, 2), 'GB')

    return 1 if bad else 0

if __name__ == '__main__':
    sys.exit(main())
