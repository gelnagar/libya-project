"""The single writer: takes what the parallel jobs produced (one folder each) and puts it into the repository, then rebuilds the shared lists."""
import json, os, shutil, sys
from . import export, pipeline as pl, region as reg, validate

def main(rid, folders):
    man = pl.Manifest(rid)
    for d in folders:
        take = []
        for root, _, files in os.walk(f'{d}/public/maps'):
            take += [os.path.join(root, f) for f in files]
        for root, _, files in os.walk(f'{d}/archive/imagery/layers'):
            for f in files:                                 # a job hands over its own layer and that layer's control files, nothing else
                p = os.path.join(root, f); l = json.load(open(p)); take.append(p); take += [f"{d}/{a['control_file']}" for a in l['alignment']]; r = reg.load(rid)
                if r['reference'].get('offset_m') is None:  # a new place: how far the two editions lie apart was measured on that machine
                    r['reference'] = l['reference']; reg.save(r)
        for x in {os.path.relpath(p, f'{d}/public/maps').split(os.sep)[0] for p in take if p.startswith(f'{d}/public/maps')}:
            shutil.rmtree(f'{reg.ROOT}/public/maps/{x}', ignore_errors=True)
        for p in take:
            q = os.path.join(reg.ROOT, os.path.relpath(p, d)); os.makedirs(os.path.dirname(q), exist_ok=True); shutil.copyfile(p, q)
        p = f'{d}/archive/imagery/manifest/{rid}.json'
        if os.path.exists(p):                                # newest word on each task wins
            for k, t in json.load(open(p))['tasks'].items():
                if t.get('updated', '') >= man.d['tasks'].get(k, {}).get('updated', ''):
                    man.d['tasks'][k] = t
    reg.write_json(man.path, man.d); validate.witnesses(reg.load(rid), man)      # each job knew the other dates only as they were before
    export.run(reg.load(rid))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
