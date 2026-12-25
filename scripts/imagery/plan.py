"""A new place from a region file with only a name and a box: the working window with the most pins, and the free scenes that cover it."""
import json
from shapely.geometry import Polygon, box
from . import region as reg

MONTH = 'January February March April May June July August September October November December'.split()

def frames(scenes, bbox, start=None, end=None, least=.5):
    """The free sharp frames worth trying over a window, newest date first (new film looks most like the reference picture; older dates can
    then lean on the finished ones). A date photographed by both cameras gets the one whose frames cover more; one layer per month.
    Returns [dict(month, date, dataset, scenes, share of the window)]."""
    W = box(*bbox); days, out = {}, {}
    for s in scenes:                                         # the stated outlines are only good to a few km, so half of the window is enough to try a frame
        if (start and s['date'] < start) or (end and s['date'][:len(end)] > end) or not s.get('free') or s['dataset'] not in ('declassii', 'declassiii') or not (s.get('resolution') or '').startswith('2 to 4 feet'):
            continue
        q = Polygon(s['footprint']).buffer(0).intersection(W)
        if q.area > .2 * W.area:
            days.setdefault((s['date'], s['dataset']), {}).setdefault(s.get('camera'), []).append((q, s))
    for (d, ds), cams in days.items():
        for S in cams.values():
            have, use = box(0, 0, 0, 0), []
            for q, s in sorted(S, key=lambda v: (-v[0].area, v[1]['entityId'])):
                if have.union(q).area - have.area > .1 * W.area:
                    have = have.union(q); use.append(s['entityId'])
            v = dict(month=d[:7], date=d, dataset=ds, scenes=use, share=round(have.area / W.area, 2)); old = out.get(d[:7])
            if v['share'] >= least and (old is None or (v['share'], -len(use)) > (old['share'], -len(old['scenes']))):
                out[d[:7]] = v
    return sorted(out.values(), key=lambda v: v['date'], reverse=True)

def run(r, area, write=False, say=print, start=None, end=None):
    if r.get('area_km2') != area or 'pilot_bbox' not in r:
        w = reg.pick_window(r, area); say(f"window {w['bbox']}: {w['land_km2']} km2 of land, {w['pins']} pins"); r['pilot_bbox'], r['area_km2'] = w['bbox'], area
    out = []
    for v in frames(json.load(open(f'{reg.ROOT}/archive/imagery/catalog/libya.json'))['scenes'], r['pilot_bbox'], start, end):
        kh7 = v['dataset'] == 'declassii'; say(f"  {v['date']}  {v['dataset']}  {', '.join(v['scenes'])}: about {100 * v['share']:.0f}% of the window by the stated outlines")
        out.append(dict(id=f"{r['id']}-{v['month']}", title=f"{r['name']}, {MONTH[int(v['date'][5:7]) - 1]} {v['date'][:4]} ({'KH-7 GAMBIT' if kh7 else 'KH-9 HEXAGON'})", scenes=v['scenes'], level=17 if kh7 else 16))
    if r.get('layers') and [(l['id'], l['scenes']) for l in r['layers']] != [(l['id'], l['scenes']) for l in out]:
        say('the region file has its own layer list, which is kept; empty its "layers" to take the one above')
    r['layers'] = r.get('layers') or out
    if not out:
        say('no free sharp frame covers this window; `registry --near` lists the coarser ones')
    r.setdefault('reference', dict(match='esri-wayback-10', site='esri-wayback-12718'))      # how far the two lie apart here is measured at the first `process`
    r['land_use'] = reg.land_use(r)[0]; say('the window\'s land today:', ', '.join(f'{100 * v:.0f}% {k}' for k, v in r['land_use'].items()))
    if write:
        reg.save(r); say('saved', f"archive/imagery/regions/{r['id']}.json")
    else:
        say('layer list:', json.dumps(out, ensure_ascii=False))
    return r
