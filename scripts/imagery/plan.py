"""A new place from a region file with only a name and a box: the working window with the most pins, and the free scenes that cover it."""
import json
from shapely.geometry import Polygon, box
from shapely.ops import unary_union
from . import region as reg

MONTH = 'January February March April May June July August September October November December'.split()

def run(r, area, write=False, say=print):
    if r.get('area_km2') != area or 'pilot_bbox' not in r:
        w = reg.pick_window(r, area); say(f"window {w['bbox']}: {w['land_km2']} km2 of land, {w['pins']} pins"); r['pilot_bbox'], r['area_km2'] = w['bbox'], area
    W = box(*r['pilot_bbox']); C = json.load(open(f'{reg.ROOT}/archive/imagery/catalog/libya.json'))['scenes']; days = {}
    for s in C:                                              # the stated outlines are only good to a few km, so half of the window is enough to try a frame
        q = Polygon(s['footprint']).buffer(0).intersection(W).area / W.area
        if s.get('free') and s['dataset'] in ('declassii', 'declassiii') and 'feet' in s['resolution'] and s['resolution'].startswith('2 to 4') and q > .2:
            days.setdefault((s['date'], s['dataset'], s.get('camera')), []).append((q, s))
    out = []
    for (d, ds, cam), S in sorted(days.items()):
        S.sort(key=lambda q: -q[0]); have, use = box(0, 0, 0, 0), []
        for q, s in S:
            new = have.union(Polygon(s['footprint']).buffer(0).intersection(W))
            if new.area - have.area > .1 * W.area:
                have = new; use.append(s['entityId'])
        i = f"{r['id']}-{d[:7]}"
        if have.area / W.area >= .5 and i not in [o['id'] for o in out]:
            out.append(dict(id=i, title=f"{r['name']}, {MONTH[int(d[5:7]) - 1]} {d[:4]} ({'KH-7 GAMBIT' if ds == 'declassii' else 'KH-9 HEXAGON'})", scenes=use, level=17 if ds == 'declassii' else 16))
            say(f"  {d}  {ds}  {len(use)} frame(s), about {100 * have.area / W.area:.0f}% of the window by the stated outlines")
    if not r.get('layers'):
        r['layers'] = out
    r.setdefault('reference', dict(match='esri-wayback-10', site='esri-wayback-12718', offset_m=[0, 0]))
    if write:
        reg.save(r); say('saved', f"archive/imagery/regions/{r['id']}.json")
    else:
        say('layer list:', json.dumps(out, ensure_ascii=False))
    return r
