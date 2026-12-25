"""python3 -m scripts.imagery <command> --region benghazi
  plan       set up a place: a city name, or --bbox w,s,e,n, or --geojson file (any shape, an administrative area too); choose the
             working window (--area-km2) and list the free scenes that cover it (--from, --to). --write saves it
  discover   search the USGS archive for the region (needs USGS_USERNAME and USGS_TOKEN)
  acquire    download the region's scenes that are not in the shared cache yet (same credentials)
  process    align the film and cut tiles; carries on where it stopped (--layer, --workers, --force, --area-km2)
  validate   the independent checks; not repeated for a picture already checked, unless --force
  export     registry, coverage outlines and the site's layer list
  report     accuracy, coverage and resolution with pictures
  status     what is done, running and left (--watch, --json); without --region every place that has work
  registry   search the national registry (--near lon,lat --from 1970 --to 1980 --collection declassii --state cached)
  estimate   what a larger area would take, from the measured figures"""
import argparse, json, sys, time, warnings

def main():
    warnings.filterwarnings('ignore', message='.*no geotransform.*')
    p = argparse.ArgumentParser(prog='libya-imagery', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); p.add_argument('command', choices='plan discover acquire process validate export report status registry estimate'.split())
    p.add_argument('--region'); p.add_argument('--area-km2', type=float); p.add_argument('--layer', action='append'); p.add_argument('--workers', type=int, default=4); p.add_argument('--force', action='store_true'); p.add_argument('--write', action='store_true', help='plan: save the result in the region file')
    p.add_argument('--bbox'); p.add_argument('--geojson'); p.add_argument('--watch', action='store_true'); p.add_argument('--json', action='store_true'); p.add_argument('--near'); p.add_argument('--from', dest='start'); p.add_argument('--to', dest='end'); p.add_argument('--collection'); p.add_argument('--state'); a = p.parse_args()
    from . import region as reg
    if not a.region and a.command not in ('status', 'registry', 'estimate'):
        p.error(f'{a.command} needs --region, for example --region benghazi')
    t0 = time.time(); say = lambda *x: print(f'[{time.time() - t0:6.0f} s]', *x, flush=True)
    if a.command == 'registry':
        from . import export
        R = export.search([float(v) for v in a.near.split(',')] if a.near else None, a.start, a.end, a.collection, a.state)
        for e in R:
            print(e['scene'], e.get('date'), e.get('camera') or e.get('collection'), e.get('stated_resolution') or '', '-', e['state'], [l['layer'] for l in e.get('layers', [])] or '')
        print(len(R), 'scenes'); return
    if a.command == 'estimate':
        from . import estimate
        estimate.run(say=print); return
    if a.command == 'discover':
        from . import discover
        sys.exit(discover.main([a.region]))
    if a.command == 'acquire':
        from . import acquire
        bad = []
        for e in sorted({e for l in reg.load(a.region)['layers'] for e in l['scenes'] if not a.layer or l['id'] in a.layer}):
            try:
                acquire.acquire(e)
            except (Exception, SystemExit) as x:              # one missing frame does not stop the others, but the run ends in error
                say(e, 'FAILED:', x); bad.append(e)
        acquire.record(); sys.exit(1 if bad else 0)
    if a.command == 'status':
        from . import status
        while True:
            S = [status.snapshot(i) for i in ([reg.load(a.region)['id']] if a.region else status.places())]; print(json.dumps(S if len(S) != 1 else S[0], indent=1) if a.json else '', end=''); a.json or [status.show(s) for s in S]
            if not a.watch:
                return
            time.sleep(10)
    if a.command == 'report':
        from . import report
        report.main(reg.load(a.region)['id']); return
    r = reg.create(a.region, [float(v) for v in a.bbox.split(',')] if a.bbox else None, a.geojson) if a.command == 'plan' else reg.load(a.region)
    if a.command == 'plan' or a.area_km2 and abs(a.area_km2 - r.get('area_km2', 0)) > .01:
        from . import plan
        r = plan.run(r, a.area_km2 or r.get('area_km2') or 25, a.write, say, a.start, a.end)
        if a.command == 'plan':
            return
    if a.command == 'process':
        from . import pipeline
        man = pipeline.Manifest(r['id']); bad = []
        for l in r['layers']:
            if not a.layer or l['id'] in a.layer:
                try:
                    q = pipeline.build(r, l, man, a.workers, a.force, say); say(l['id'], 'done:', q['coverage_land_km2'], 'km2 of land,', q['tiles']['files'], 'tiles')
                except ModuleNotFoundError:                   # nothing can be made without it: say how to install it (below)
                    raise
                except Exception as e:                        # one bad frame does not stop the others, but the run ends in error
                    say(l['id'], 'FAILED:', e); bad.append(l['id'])
        sys.exit(1 if bad else 0)
    if a.command == 'validate':
        from . import validate
        res = validate.run(r, a.layer, a.workers, say, a.force); [say(i, c['verdict']) for i, c in res.items()]; sys.exit(0 if res and all(c['passed'] for c in res.values()) else 1)
    if a.command == 'export':
        from . import export
        export.run(r, say)

if __name__ == '__main__':
    try:
        main()
    except ModuleNotFoundError as e:
        sys.exit(f'The Python package "{e.name}" is missing. Install what the pipeline needs once: pip install -r scripts/imagery/requirements.txt')
