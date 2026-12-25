"""Download USGS scenes once and keep them, unchanged, in the shared cache (GitHub release "usgs-scenes").
  python3 -m scripts.imagery.acquire --scene D3C1212-200449A004

Each film segment is stored as a losslessly compressed, tiled TIFF with reduced copies inside, so any later step can read
just the window it needs over the network instead of fetching the frame again. The pixels are checked against the original.
<scene>.json, uploaded last, lists the files with sizes and checksums; a scene that has it is never downloaded again."""
import argparse, datetime, glob, hashlib, json, os, shutil, subprocess, sys, tarfile, time, urllib.error, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from .usgs_api import ApiError, Client

HERE, RELEASE = 'archive/imagery', 'usgs-scenes'
REPO = os.environ.get('GITHUB_REPOSITORY', 'gelnagar/libya-project')
WORK = os.environ.get('USGS_WORK', 'work/usgs')
UA = 'TripoliOpenSourceArchive/1.0'
MAX_ASSET = 2_000_000_000  # GitHub refuses release files of 2 GiB and over

def catalog(entity):
    for f in sorted(glob.glob(f'{HERE}/catalog/*.json')):
        for s in json.load(open(f))['scenes']:
            if s['entityId'] == entity:
                return s
    raise SystemExit(f'{entity} is in no catalogue under {HERE}/catalog: run the search first')

def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while b := f.read(16 << 20):
            h.update(b)
    return h.hexdigest()

def cached_assets():
    r = subprocess.run(['gh', 'release', 'view', RELEASE, '-R', REPO, '--json', 'assets'], capture_output=True, text=True)
    return {a['name']: a['size'] for a in json.loads(r.stdout)['assets']} if r.returncode == 0 else {}

def ensure_release():
    if subprocess.run(['gh', 'release', 'view', RELEASE, '-R', REPO], capture_output=True).returncode:
        r = subprocess.run(['gh', 'release', 'create', RELEASE, '-R', REPO, '--latest=false', '--title', 'USGS film scans, unchanged (source cache)',
                            '--notes', 'Declassified USGS satellite film scans (public domain), stored without loss by scripts/imagery/acquire.py so that no frame is downloaded twice.'], capture_output=True, text=True)
        if r.returncode and 'already exists' not in r.stderr:   # another job may have made it a moment earlier
            raise RuntimeError(r.stderr[:300])

def upload(path):
    for attempt in range(4):
        r = subprocess.run(['gh', 'release', 'upload', RELEASE, path, '--clobber', '-R', REPO], capture_output=True, text=True)
        if r.returncode == 0:
            return
        time.sleep(10 * (attempt + 1))
    raise RuntimeError('upload failed: ' + r.stderr[:300])

def order(client, scene):
    """The download address of a scene, and the size USGS states for it."""
    opts = [o for o in client.options(scene['dataset'], [scene['entityId']]).get(scene['entityId'], []) if o.get('available')]
    if not opts:
        raise ApiError('not scanned yet (no free download)')
    o = max(opts, key=lambda x: x.get('filesize') or 0)
    label = f"libya-{scene['entityId']}-{int(time.time())}"
    try:
        r = client.call('download-request', {'downloads': [{'entityId': scene['entityId'], 'productId': o['id']}], 'label': label}) or {}
    except ApiError as e:   # sent once only; if the answer was lost, the order can still be found by its label
        print('request answer lost, looking it up:', e); r = {}
    urls = [d['url'] for d in r.get('availableDownloads') or [] if d.get('url')]
    for _ in range(60):
        if urls:
            return urls[0], o.get('filesize') or 0
        time.sleep(20)
        rr = client.call('download-retrieve', {'label': label}) or {}
        urls = [d['url'] for d in rr.get('available') or [] if d.get('url')]
    raise ApiError('USGS did not make the download ready within 20 minutes')

def fetch(url, dest, tries=6):
    """Download to dest, carrying on from where it stopped if the connection drops."""
    total = None
    for attempt in range(tries):
        have = os.path.getsize(dest) if os.path.exists(dest) else 0
        if total and have == total:
            return total
        head = {'User-Agent': UA, **({'Range': f'bytes={have}-'} if have else {})}
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=300) as r:
                if have and r.status != 206:
                    have = 0   # the server cannot resume: start again
                n = int(r.headers.get('Content-Length') or 0)
                total = have + n if n else None
                with open(dest, 'ab' if have else 'wb') as f:
                    shutil.copyfileobj(r, f, 8 << 20)
            size = os.path.getsize(dest)
            if total is None or size == total:
                return size
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as e:
            print('download interrupted at', os.path.getsize(dest) if os.path.exists(dest) else 0, 'bytes:', type(e).__name__)
        time.sleep(5 * (attempt + 1))
    raise RuntimeError('download did not complete')

def unpack(path, dest):
    os.makedirs(dest, exist_ok=True)
    if tarfile.is_tarfile(path):
        with tarfile.open(path) as t:
            t.extractall(dest, filter='data')
    elif zipfile.is_zipfile(path):
        zipfile.ZipFile(path).extractall(dest)
    else:
        shutil.move(path, os.path.join(dest, 'frame.tif'))
    tifs = sorted(p for p in glob.glob(dest + '/**/*', recursive=True) if p.lower().endswith(('.tif', '.tiff')))
    if not tifs:
        raise RuntimeError('no TIFF inside the download')
    return tifs

def store(tif, out):
    """Lossless tiled copy with reduced copies inside; returns its record. Fails if one pixel differs from the original."""
    from osgeo import gdal
    gdal.UseExceptions()
    src = gdal.Open(tif)
    gdal.Translate(out, src, format='COG', creationOptions=['COMPRESS=DEFLATE', 'PREDICTOR=YES', 'BLOCKSIZE=512', 'OVERVIEW_RESAMPLING=AVERAGE', 'OVERVIEW_COMPRESS=JPEG', 'OVERVIEW_QUALITY=90', 'NUM_THREADS=ALL_CPUS', 'BIGTIFF=IF_SAFER'])
    a = [src.GetRasterBand(b + 1).Checksum() for b in range(src.RasterCount)]
    dst = gdal.Open(out)
    b = [dst.GetRasterBand(i + 1).Checksum() for i in range(dst.RasterCount)]
    if a != b or (src.RasterXSize, src.RasterYSize) != (dst.RasterXSize, dst.RasterYSize):
        raise RuntimeError(f'{os.path.basename(tif)}: stored copy differs from the original')
    size = os.path.getsize(out)
    if size >= MAX_ASSET:
        raise RuntimeError(f'{os.path.basename(out)} is {size} bytes, over the release limit')
    return {'file': os.path.basename(out), 'width': src.RasterXSize, 'height': src.RasterYSize, 'dtype': gdal.GetDataTypeName(src.GetRasterBand(1).DataType),
            'bytes': size, 'sha256': sha256(out), 'original': {'bytes': os.path.getsize(tif), 'sha256': sha256(tif), 'pixel_checksum': a}}

def acquire(entity):
    scene, have = catalog(entity), cached_assets()
    if f'{entity}.json' in have:
        print(entity, 'already in the cache'); return
    if not scene['free']:
        raise SystemExit(f'{entity} has no free scan')
    ensure_release()
    d = os.path.join(WORK, entity); shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    t0 = time.time()
    with Client() as c:
        try:
            url, stated = order(c, scene)
        except ApiError as e:
            raise SystemExit(f'{entity}: {c.scrub(e)}')
        requests = c.requests
    t1 = time.time()
    got = fetch(url, f'{d}/download'); t2 = time.time()
    if stated and got != stated:
        print(entity, 'note: USGS states', stated, 'bytes, received', got)
    archive = {'bytes': got, 'stated_bytes': stated, 'sha256': sha256(f'{d}/download')}
    tifs = unpack(f'{d}/download', f'{d}/x')
    if os.path.exists(f'{d}/download'):
        os.remove(f'{d}/download')
    segs, t3 = [], time.time()
    with ThreadPoolExecutor(1) as up:   # upload one segment while the next is being compressed
        jobs = []
        for tif in tifs:
            out = f'{d}/' + (os.path.basename(tif).rsplit('.', 1)[0] if os.path.basename(tif).startswith(entity[:8]) else f'{entity}_a') + '.tif'
            segs.append(store(tif, out)); os.remove(tif)
            print(' ', segs[-1]['file'], segs[-1]['width'], 'x', segs[-1]['height'], round(segs[-1]['bytes'] / 1e6), 'MB', round(time.time() - t3), 's')
            jobs.append(up.submit(lambda p: (upload(p), os.remove(p)), out))
        for j in jobs:
            j.result()
    rec = {**{k: scene[k] for k in ('entityId', 'dataset', 'date', 'camera', 'resolution', 'mission', 'footprint', 'browse')}, 'licence': 'Public domain (U.S. government work)',
           'source': 'USGS EarthExplorer (EROS Archive, declassified satellite imagery)', 'cache': f'https://github.com/{REPO}/releases/download/{RELEASE}/',
           'archive': archive, 'segments': segs, 'acquired': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
           'timing_s': {'order': round(t1 - t0), 'download': round(t2 - t1), 'store_and_upload': round(time.time() - t3)}, 'api_requests': requests}
    json.dump(rec, open(f'{d}/{entity}.json', 'w'), indent=1)
    upload(f'{d}/{entity}.json')
    shutil.rmtree(d, ignore_errors=True)
    print(entity, 'cached', len(segs), 'segments', rec['timing_s'], 'API requests', requests)

def record():
    """Copy every cached scene's record into the repository (one writer, after all downloads)."""
    os.makedirs(f'{HERE}/scenes', exist_ok=True)
    for name in cached_assets():
        if name.endswith('.json') and not os.path.exists(f'{HERE}/scenes/{name}'):
            subprocess.run(['gh', 'release', 'download', RELEASE, '-R', REPO, '-p', name, '-D', f'{HERE}/scenes'], check=True); print('recorded', name)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--scene', action='append', default=[]); ap.add_argument('--record', action='store_true')
    a = ap.parse_args()
    for s in a.scene:
        acquire(s)
    if a.record:
        record()

if __name__ == '__main__':
    sys.exit(main())
