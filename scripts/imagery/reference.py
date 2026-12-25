"""Today's (or an earlier year's) reference imagery over an area, as one GeoTIFF in web-map coordinates. Used only to line film up; never republished.
Names: esri-wayback-<release>, e.g. esri-wayback-10 (20 Feb 2014). Tiles are fetched once and kept on disk."""
import concurrent.futures as cf, math, os, time, urllib.request
import numpy as np

WAYBACK = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{r}/{z}/{y}/{x}'
UA = 'TripoliOpenSourceArchive/1.0'
R = 6378137.0
HALF = math.pi * R

def merc(lon, lat):
    return math.radians(lon) * R, math.asinh(math.tan(math.radians(lat))) * R

def lonlat(x, y):
    return math.degrees(x / R), math.degrees(math.atan(math.sinh(y / R)))

def tile_range(bbox, z):
    n, s = 2 ** z, 2 * HALF / 2 ** z
    x0, y0 = merc(bbox[0], bbox[1]); x1, y1 = merc(bbox[2], bbox[3])
    return int((x0 + HALF) // s), int((HALF - y1) // s), int((x1 + HALF) // s), int((HALF - y0) // s)

def fetch_tile(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 200:
        return True
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=40) as r:
                b = r.read()
            open(path + '.part', 'wb').write(b); os.replace(path + '.part', path)
            return True
        except Exception:
            time.sleep(1 + 2 * k)
    return False

def mosaic(name, bbox, z, cache, out, workers=12):
    """Write a 3-band GeoTIFF (EPSG:3857). Returns the number of tiles that could not be fetched (left black)."""
    import cv2, rasterio
    from rasterio.transform import from_origin
    rel = name.rsplit('-', 1)[1]
    a, b, c, d = tile_range(bbox, z)
    img = np.zeros((3, (d - b + 1) * 256, (c - a + 1) * 256), np.uint8)
    def one(t):
        x, y = t; p = f'{cache}/{name}/{z}/{x}/{y}.jpg'
        return t, cv2.imread(p) if fetch_tile(WAYBACK.format(r=rel, z=z, x=x, y=y), p) else None
    missing = 0
    with cf.ThreadPoolExecutor(workers) as ex:
        for (x, y), im in ex.map(one, [(x, y) for y in range(b, d + 1) for x in range(a, c + 1)]):
            if im is None or im.shape[:2] != (256, 256):
                missing += 1; continue
            img[:, (y - b) * 256:(y - b + 1) * 256, (x - a) * 256:(x - a + 1) * 256] = im[:, :, ::-1].transpose(2, 0, 1)
    s = 2 * HALF / 2 ** z / 256
    with rasterio.open(out, 'w', driver='GTiff', width=img.shape[2], height=img.shape[1], count=3, dtype='uint8', crs='EPSG:3857',
                       transform=from_origin(a * 256 * s - HALF, HALF - b * 256 * s, s, s), compress='deflate', tiled=True) as f:
        f.write(img)
    return missing
