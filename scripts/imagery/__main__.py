"""python3 -m scripts.imagery <command> --region benghazi
  plan       choose the working window (--area-km2) and list the free scenes that cover it, as a ready layer list
  discover   search the USGS archive for the region (needs USGS_USERNAME and USGS_TOKEN)
  acquire    download the region's scenes that are not in the shared cache yet (same credentials)
  process    align the film and cut tiles; carries on where it stopped (--layer, --workers, --force, --area-km2)
  validate   the independent checks
  export     registry, coverage outlines and the site's layer list
  status     what is done, running and left (--watch, --json)
  registry   search the national registry (--near lon,lat --from 1970 --to 1980 --collection declassii --state cached)
  estimate   what a larger area would take, from the measured figures"""
import argparse, json, sys, time, warnings

def main():
    warnings.filterwarnings('ignore', message='.*no geotransform.*')
    p = argparse.ArgumentParser(prog='libya-imagery', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); p.add_argument('command', choices='plan discover acquire process validate export status registry estimate'.split())
    p.add_argument('--region', default='benghazi'); p.add_argument('--area-km2', type=float); p.add_argument('--layer', action='append'); p.add_argument('--workers', type=int, default=4); p.add_argument('--force', action='store_true'); p.add_argument('--write', action='store_true', help='plan: save the result in the region file')
    p.add_argument('--watch', action='store_true'); p.add_argument('--json', action='store_true'); p.add_argument('--near'); p.add_argument('--from', dest='start'); p.add_argument('--to', dest='end'); p.add_argument('--collection'); p.add_argument('--state'); a = p.parse_args()
    from . import region as reg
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
    if a.command in ('discover', 'acquire'):
        import runpy
        if a.command == 'discover':
            sys.argv = ['discover', '--region', a.region]; runpy.run_module('scripts.imagery.discover', run_name='__main__'); return
        for e in sorted({e for l in reg.load(a.region)['layers'] for e in l['scenes']}):
            sys.argv = ['acquire', '--scene', e]; runpy.run_module('scripts.imagery.acquire', run_name='__main__')
        return
    r = reg.load(a.region)
    if a.command == 'status':
        from . import status
        while True:
            s = status.snapshot(a.region); print(json.dumps(s, indent=1) if a.json else '', end=''); a.json or status.show(s)
            if not a.watch:
                return
            time.sleep(10)
    if a.command == 'plan' or a.area_km2 and abs(a.area_km2 - r.get('area_km2', 0)) > .01:
        from . import plan
        r = plan.run(r, a.area_km2 or r.get('area_km2') or 25, a.write, say)
        if a.command == 'plan':
            return
    if a.command == 'process':
        from . import pipeline
        man = pipeline.Manifest(r['id']); bad = []
        for l in r['layers']:
            if not a.layer or l['id'] in a.layer:
                try:
                    q = pipeline.build(r, l, man, a.workers, a.force, say); say(l['id'], 'done:', q['coverage_land_km2'], 'km2 of land,', q['tiles']['files'], 'tiles')
                except Exception as e:                        # one bad frame does not stop the others, but the run ends in error
                    say(l['id'], 'FAILED:', e); bad.append(l['id'])
        sys.exit(1 if bad else 0)
    if a.command == 'validate':
        from . import validate
        res = validate.run(r, a.layer, a.workers, say); sys.exit(0 if all(c['passed'] for c in res.values()) else 1)
    if a.command == 'export':
        from . import export
        export.run(r, say)

if __name__ == '__main__':
    main()
