"""What more of Libya would take, worked out from what the finished layers really took. Nothing here is a promise: time grows in
proportion to the area matched, on the machine the layers were made on."""
import glob, json, math, os
import numpy as np
from . import pipeline as pl, region as reg

R = 6371.0072
def km2(g):
    """True area on a sphere (cylindrical equal-area)."""
    import shapely
    return shapely.transform(g, lambda c: np.stack([R * np.radians(c[:, 0]), R * np.sin(np.radians(c[:, 1]))], 1)).area

def measured():
    """Per layer and per km2 (tiles and seconds counted over everything photographed inside the window, harbour included)."""
    out = []
    for p in sorted(glob.glob(pl.LAY.format('*', '*'))):
        l = json.load(open(p)); T = json.load(open(pl.MAN.format(l['region'])))['tasks']
        from shapely.geometry import shape
        a = km2(shape(l['coverage'])); fit = sum(T[f'match:{s}'].get('seconds_all_runs') or T[f'match:{s}'].get('seconds') or 0 for s in l['scenes'] if f'match:{s}' in T); rest = sum(T[k].get('seconds') or 0 for k in (f'picture:{l["id"]}', f'tiles:{l["id"]}', f'validate:{l["id"]}') if k in T)
        S = [json.load(open(f'{reg.ROOT}/archive/imagery/scenes/{s}.json')) for s in l['scenes']]
        out.append(dict(layer=l['id'], level=l['levels'][1], km2=round(a, 1), files=l['tiles']['files'], mb=round(l['tiles']['bytes'] / 1e6, 2), match_seconds=round(fit), other_seconds=round(rest), scan_gb=round(sum(x['bytes'] for s in S for x in s['segments']) / 1e9, 2), download_gb=round(sum(s['archive']['bytes'] for s in S), 2) if all('bytes' in s['archive'] for s in S) else None))
        if out[-1]['download_gb']:
            out[-1]['download_gb'] = round(out[-1]['download_gb'] / 1e9, 2)
    return out

def run(say=print, write=True):
    import shapely
    from shapely.geometry import Polygon, shape
    from shapely.ops import unary_union
    M = [m for m in measured() if m['match_seconds']]; m16 = [m for m in M if m['level'] == 16] or M; per = lambda k: sum(m[k] for m in m16) / sum(m['km2'] for m in m16)
    rate = dict(match_seconds_per_km2=round(per('match_seconds'), 1), other_seconds_per_km2=round(per('other_seconds'), 1), tile_mb_per_km2=round(per('mb'), 3), tile_files_per_km2=round(per('files'), 2))
    L = shape(json.load(open(f'{reg.ROOT}/archive/imagery/regions/libya-land.geojson'))['geometry']); C = json.load(open(f'{reg.ROOT}/archive/imagery/catalog/libya.json'))['scenes']
    sharp = [s for s in C if s.get('free') and s['dataset'] in ('declassii', 'declassiii') and s['resolution'] == '2 to 4 feet']; P = [Polygon(s['footprint']).buffer(0).intersection(L) for s in sharp]
    seen = unary_union(P); stack = sum(km2(p) for p in P); days = {}
    for s, p in zip(sharp, P):
        days.setdefault(s['date'], []).append(p)
    dated = sum(km2(unary_union(v)) for v in days.values())                  # each place counted once per date, overlaps between neighbouring frames left out
    cities = {}
    for p in sorted(glob.glob(f'{reg.ROOT}/archive/imagery/regions/*.json')):
        r = json.load(open(p)); b = r.get('pilot_bbox') or (r.get('centre') and [r['centre'][0] - .03, r['centre'][1] - .025, r['centre'][0] + .03, r['centre'][1] + .025])
        if b:
            B = shapely.box(*b); cities[r['id']] = dict(name=r['name'], dates=sorted({s['date'] for s, q in zip(sharp, P) if Polygon(s['footprint']).buffer(0).intersection(B).area > .5 * B.area}))
    def cost(a, files=True):
        h = a * (rate['match_seconds_per_km2'] + rate['other_seconds_per_km2']) / 3600; return dict(km2=round(a), machine_hours=round(h, 1), hours_on_20_cloud_machines=round(h / 20, 1), tile_gb=round(a * rate['tile_mb_per_km2'] / 1e3, 1), tile_files=round(a * rate['tile_files_per_km2']))
    n = sum(len(c['dates']) for c in cities.values()); per_layer = sum(m['km2'] for m in m16) / len(m16)
    out = dict(measured=M, rates=rate, land_km2=round(km2(L)), sharp_free_frames=len(sharp), dates=len(days), land_seen_at_least_once_km2=round(km2(seen)), share_of_land=round(km2(seen) / km2(L), 3), scans_to_download_gb=round(sum(s['bytes'] or 0 for s in sharp) / 1e9), cities=cities,
               city_windows=dict(layers=n, **cost(n * per_layer)), everything_once=cost(km2(seen)), every_date=cost(dated), notes=['Areas from the archive\'s own frame outlines, which are off by a few km.', 'Matching time assumes the same dense matching as in a city; open desert needs far fewer windows.', 'Land outside these frames has no free sharp picture: for it there is only Landsat or the coarser film.'])
    if write:
        reg.write_json(f'{reg.ROOT}/archive/imagery/estimate.json', out)
    say(f"Measured: {rate['match_seconds_per_km2']} s of matching and {rate['other_seconds_per_km2']} s of the rest per km2, {rate['tile_mb_per_km2']} MB and {rate['tile_files_per_km2']} tiles per km2 ({len(m16)} layers).")
    say(f"Free sharp film: {len(sharp)} frames on {len(days)} dates; they show {out['land_seen_at_least_once_km2']:,} km2 of land at least once, {100 * out['share_of_land']:.0f}% of Libya. Scans: {out['scans_to_download_gb']} GB.")
    for k, t in (('city_windows', 'City windows'), ('everything_once', 'All of it, one date each'), ('every_date', 'All of it, every date')):
        c = out[k]; say(f"{t}: {c['km2']:,} km2, {c['machine_hours']:,} machine hours ({c['hours_on_20_cloud_machines']:,} h on 20 machines), {c['tile_gb']:,} GB in {c['tile_files']:,} tiles")
    return out
