"""One client for the USGS EarthExplorer M2M API, shared by every imagery step.

One login per run, a pause between requests, retries with back-off on temporary faults, pagination, and a count of requests.
Credentials come only from USGS_USERNAME / USGS_TOKEN (GitHub Actions secrets) and are removed from every error message."""
import json, os, time, urllib.error, urllib.request

API = 'https://m2m.cr.usgs.gov/api/api/json/stable/'
RETRY_HTTP = {429, 500, 502, 503, 504}
RETRY_CODES = {'RATE_LIMIT', 'RATE_LIMIT_USER_DL', 'SERVER_ERROR'}
# asking twice for these could create a second order, so they are sent once
SEND_ONCE = {'download-request'}

class ApiError(RuntimeError):
    pass

class Client:
    def __init__(self, user=None, token=None, pause=0.4, tries=5, opener=urllib.request.urlopen, sleep=time.sleep):
        self.user, self.token = user or os.environ.get('USGS_USERNAME'), token or os.environ.get('USGS_TOKEN')
        self.pause, self.tries, self.opener, self.sleep = pause, tries, opener, sleep
        self.key, self.requests, self.retries, self._last = None, 0, 0, 0.0

    def __enter__(self):
        if not self.user or not self.token:
            raise ApiError('USGS_USERNAME / USGS_TOKEN are missing')
        self.key = self.call('login-token', {'username': self.user, 'token': self.token})
        return self

    def __exit__(self, *exc):
        try:
            self.call('logout', {})
        except Exception:
            pass
        self.key = None

    def scrub(self, text):
        for v in (self.key, self.token, self.user):
            if v:
                text = str(text).replace(v, '***')
        return str(text)

    def call(self, endpoint, payload):
        tries = 1 if endpoint in SEND_ONCE else self.tries
        for attempt in range(tries):
            wait = self.pause - (time.monotonic() - self._last)
            if wait > 0:
                self.sleep(wait)
            self._last = time.monotonic()
            self.requests += 1
            head = {'Content-Type': 'application/json', **({'X-Auth-Token': self.key} if self.key else {})}
            try:
                with self.opener(urllib.request.Request(API + endpoint, data=json.dumps(payload).encode(), headers=head), timeout=180) as r:
                    j = json.load(r)
                if not j.get('errorCode'):
                    return j.get('data')
                err, again = f"{endpoint}: {j['errorCode']} {j.get('errorMessage')}", j['errorCode'] in RETRY_CODES
            except urllib.error.HTTPError as e:
                err, again = f'{endpoint}: HTTP {e.code}', e.code in RETRY_HTTP
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                err, again = f'{endpoint}: {e}', True
            if not again or attempt == tries - 1:
                raise ApiError(self.scrub(err))
            self.retries += 1
            self.sleep(min(60, 3 * 2 ** attempt))

    def scenes(self, dataset, bbox, page=500):
        """Every scene of a dataset that touches bbox (lon0, lat0, lon1, lat1), page by page."""
        area = {'filterType': 'mbr', 'lowerLeft': {'longitude': bbox[0], 'latitude': bbox[1]}, 'upperRight': {'longitude': bbox[2], 'latitude': bbox[3]}}
        start = 1
        while True:
            res = self.call('scene-search', {'datasetName': dataset, 'maxResults': page, 'startingNumber': start, 'metadataType': 'full', 'sceneFilter': {'spatialFilter': area}}) or {}
            rows = res.get('results') or []
            yield from rows
            nxt = res.get('nextRecord') or 0
            if not rows or nxt <= start or start + len(rows) > (res.get('totalHits') or 0):
                return
            start = nxt

    def options(self, dataset, ids, batch=100):
        """{entityId: [download options]}: 'available' says whether a free scan exists."""
        out = {}
        for i in range(0, len(ids), batch):
            for o in self.call('download-options', {'datasetName': dataset, 'entityIds': ids[i:i + batch]}) or []:
                out.setdefault(o['entityId'], []).append(o)
        return out
