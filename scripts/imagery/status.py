"""What the pipeline is doing, in one screen. Downloaded, processed and independently checked are counted apart. JSON with --json."""
import glob, json, os, shutil, time
from . import pipeline as pl, region as reg

def alive(pid):
    try:
        os.kill(pid, 0); return True
    except (OSError, TypeError):
        return False

def cpu():
    a = [list(map(int, open('/proc/stat').readline().split()[1:8]))]; time.sleep(.3); a.append(list(map(int, open('/proc/stat').readline().split()[1:8])))
    d = [y - x for x, y in zip(*a)]; return round(100 * (1 - (d[3] + d[4]) / max(1, sum(d))))

def places():
    """Every place something was done for."""
    return sorted({os.path.basename(p)[:-5] for p in glob.glob(f'{reg.ROOT}/archive/imagery/manifest/*.json')} | {p.split('/')[-2] for p in glob.glob(pl.LAY.format('*', '*'))})

def snapshot(rid):
    r = reg.load(rid); m = pl.Manifest(rid).d['tasks']; T = list(m.values()); st = {}
    for t in T:
        s = 'stopped' if t['state'] == 'running' and not alive(t.get('worker')) else t['state']; st[s] = st.get(s, 0) + 1
    scenes = sorted({e for l in r['layers'] for e in l['scenes']}); cached = [e for e in scenes if os.path.exists(f'{reg.ROOT}/archive/imagery/scenes/{e}.json')]; L = []
    for l in r['layers']:
        p = pl.LAY.format(rid, l['id']); q = json.load(open(p)) if os.path.exists(p) else None; c = (q or {}).get('checks') or {}
        L.append(dict(layer=l['id'], date=q and q['date'], km2=q and q['coverage_land_km2'], error=q and (c.get('error_for_readers') or q.get('stated_error')), state={'passed': 'checked', 'failed': 'failed its check', 'not judged': 'not judged'}.get(c.get('verdict')) or ('processed' if q else 'waiting')))
    out = dict(region=rid, at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), tasks=st, failures={k: t['error'] for k, t in m.items() if t['state'] == 'failed'}, scenes=dict(wanted=len(scenes), downloaded=len(cached), api_requests=sum(json.load(open(f'{reg.ROOT}/archive/imagery/scenes/{e}.json')).get('api_requests', 0) for e in cached)),
               land_km2=dict(processed=round(sum(l['km2'] or 0 for l in L), 1), checked=round(sum(l['km2'] or 0 for l in L if l['state'] == 'checked'), 1)), layers=L, remaining=[l['layer'] for l in L if l['state'] != 'checked'])
    busy = [k for k, t in m.items() if t['state'] == 'running' and alive(t.get('worker'))]; sec = sum(t.get('seconds_all_runs') or t.get('seconds') or 0 for t in T if t['state'] == 'done'); out['working_on'] = busy; out['seconds_of_work'] = round(sec); out['km2_per_hour'] = round(out['land_km2']['processed'] / sec * 3600, 1) if sec else None
    for e in {x for l in r['layers'] for x in l['scenes']}:                  # windows matched so far, for frames still in work
        p = max(glob.glob(f'{reg.CACHE}/work/{rid}/{e}-*/windows.jsonl'), key=os.path.getmtime, default=None)
        if f'match:{e}' in busy and p:
            out.setdefault('windows_done', {})[e] = sum(1 for _ in open(p))
    if os.path.exists('/proc/meminfo'):
        M = {l.split(':')[0]: int(l.split()[1]) for l in open('/proc/meminfo')}; N = [l.split() for l in open('/proc/net/dev').readlines()[2:] if 'lo:' not in l]; d = shutil.disk_usage(reg.CACHE if os.path.exists(reg.CACHE) else '/')
        out['machine'] = dict(cpu_percent=cpu(), load=os.getloadavg()[0], memory_used_gb=round((M['MemTotal'] - M['MemAvailable']) / 1e6, 1), memory_gb=round(M['MemTotal'] / 1e6, 1), disk_free_gb=round(d.free / 1e9, 1), network_in_gb=round(sum(int(n[1]) for n in N) / 1e9, 1))
    return out

def show(s):
    m = s.get('machine') or {}; t = s['tasks']; sc = s['scenes']
    print(f"{s['region']}  {s['at']}\n  scenes      {sc['downloaded']} of {sc['wanted']} downloaded once, {sc['api_requests']} API requests\n  tasks       " + (', '.join(f'{v} {k}' for k, v in sorted(t.items())) or 'none yet') + f"\n  working on  {', '.join(s['working_on']) or 'nothing'} {s.get('windows_done') or ''}\n  land        {s['land_km2']['processed']} km2 processed, {s['land_km2']['checked']} km2 independently checked ({s['km2_per_hour'] or '-'} km2 an hour)")
    for l in s['layers']:
        print(f"  {l['layer']:<22}{l['state']:<17}" + (f"{l['km2']:>6} km2" if l['km2'] else '') + (f"   error: typically {l['error']['median_m']} m, 95% within {l['error']['p95_m']} m" if l['error'] else ''))
    if m:
        print(f"  machine     CPU {m['cpu_percent']}%  memory {m['memory_used_gb']} of {m['memory_gb']} GB  disk free {m['disk_free_gb']} GB  network in {m['network_in_gb']} GB")
    [print('  FAILED', k, v) for k, v in s['failures'].items()]
