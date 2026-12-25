"""python3 -m unittest scripts.imagery.test_imagery      Made-up film with a known answer; no network, no matcher, about 20 seconds."""
import contextlib, io, json, os, shutil, sys, tempfile, time, types, unittest
import numpy as np

TMP = tempfile.mkdtemp(); os.environ['IMAGERY_CACHE'] = TMP
from . import accuracy as acc, align, blind, film, match, pipeline as pl, plan, reference as ref, region as reg, tiles, validate
BOX = [20.060, 32.100, 20.072, 32.110]; K = align.scale_at(32.105); C0 = np.array(ref.merc(20.066, 32.105))

def true_map(g):
    """A film turned by 187 degrees, 0.8 m a pixel, bent a little, 3200 x 2800 pixels."""
    q = (np.asarray(g, float).reshape(-1, 2) - C0) * K; a = np.radians(187); R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]); u = q @ R.T / .8
    return np.stack([1600 + u[:, 0] + 4e-6 * u[:, 1] ** 2, 1400 - u[:, 1] + 3e-6 * u[:, 0] * u[:, 1]], 1)

def scene(x, y):
    """Something to photograph: streets and blocks, as a smooth function of ground metres."""
    return 128 + 50 * np.sin(x / 9) * np.cos(y / 11) + 40 * np.sin((x + 2 * y) / 23) + 20 * np.sign(np.sin(x / 41)) * np.sign(np.sin(y / 37))

def offset(v, X, Y):
    """How far v lies from scene, in ground metres, and the contrast kept: least squares with exact slopes, away from the hard edges.
    (Phase correlation reads a true 0.20 as 0.28 on this pattern, so it is not used.)"""
    v, X, Y = v.ravel(), X.ravel(), Y.ravel(); far = (abs(np.sin(X / 41)) > .08) & (abs(np.sin(Y / 37)) > .08); X, Y, v = X[far], Y[far], v[far]
    A = np.stack([(scene(X + .05, Y) - scene(X - .05, Y)) / .1, (scene(X, Y + .05) - scene(X, Y - .05)) / .1, scene(X, Y), np.ones(X.size)], 1); k = np.linalg.lstsq(A, v, rcond=None)[0]; return k[0] / k[2], k[1] / k[2], k[2]

def film_file(path):
    import rasterio
    gx, gy = np.meshgrid(np.arange(3200) + .5, np.arange(2800) + .5); g = np.stack([gx.ravel(), gy.ravel()], 1)
    e = np.array([C0, C0 + (1, 0), C0 + (0, 1)]); f = true_map(e); J = np.linalg.inv(np.stack([f[1] - f[0], f[2] - f[0]], 1)); w = C0 + (g - f[0]) @ J.T
    for _ in range(3):                                      # invert the true map by Newton steps
        w = w - (true_map(w) - g) @ J.T
    v = scene((w[:, 0] - C0[0]) * K, (w[:, 1] - C0[1]) * K).reshape(gx.shape); v[:200] = 3; v[2600:] = 3
    with rasterio.open(path, 'w', driver='GTiff', width=3200, height=2800, count=1, dtype='uint8', tiled=True, compress='deflate') as d:
        d.write(np.clip(v, 0, 255).astype(np.uint8), 1)

def wants_the_matcher(_):
    return match.loftr(np.zeros((64, 64), np.uint8), np.zeros((64, 64), np.uint8))

@contextlib.contextmanager
def put(where, **new):
    """These names stand for something else for a while."""
    old = {k: getattr(where, k) for k in new}; [setattr(where, k, v) for k, v in new.items()]
    try:
        yield
    finally:
        [setattr(where, k, v) for k, v in old.items()]

def slow_first(a):
    """Stands in for the matcher on one window of a scan: the right half of the scan would do, the likelier window there takes longer."""
    path, _, _, x, y, *_ = a; time.sleep(.5 * (x > 0 and y == 0)); return (100 + y, (path, align._G['start'])) if x else (0, None)

class Known(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.f = TMP + '/film.tif'; film_file(cls.f)
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TMP, ignore_errors=True)

    def test_coordinates_round_trip(self):
        for p in ((20.06, 32.1), (13.2, 32.9), (15.0, 20.0)):
            np.testing.assert_allclose(ref.lonlat(*ref.merc(*p)), p, atol=1e-10)

    def test_quarter_turns(self):
        a = np.arange(84).reshape(7, 12)
        for k in range(4):
            b = np.rot90(a, k); y, x = np.mgrid[:b.shape[0], :b.shape[1]]; p = align.unturn(np.stack([x.ravel() + .5, y.ravel() + .5], 1), k, 12, 7).astype(int)
            self.assertTrue((a[p[:, 1], p[:, 0]] == b.ravel()).all())

    def test_picture_lands_where_it_should(self):
        """Film resampled with the true map must agree with the scene to a small part of a pixel (catches half-pixel slips)."""
        out = TMP + '/p.tif'; fr = [dict(path=self.f, map=true_map, size=(3200, 2800), edges=((0, 200), (0, 2600)), trim=50)]
        tiles.picture(fr, BOX, 16, out, (0, 255), workers=2)
        import cv2, rasterio
        with rasterio.open(out) as d:
            g, a = d.read(1).astype(np.float32), d.read(2); t = d.transform
        y, x = np.mgrid[0:g.shape[0], 0:g.shape[1]]; X, Y = (t.a * (x + .5) + t.c - C0[0]) * K, (t.e * (y + .5) + t.f - C0[1]) * K; ys, xs = np.nonzero(a == 255); m = 256
        c = ((ys.min() + ys.max()) // 2, (xs.min() + xs.max()) // 2); w = np.s_[c[0] - m:c[0] + m, c[1] - m:c[1] + m]; self.assertTrue((a[w] == 255).all())
        np.testing.assert_allclose(offset(scene(X[w] + .2, Y[w] + .1), X[w], Y[w])[:2], [.2, .1], atol=.005)      # the ruler itself first
        east, north, contrast = offset(g[w], X[w], Y[w]); self.assertLess(np.hypot(east, north), .02); self.assertGreater(contrast, .9)
        idx = tiles.cut(out, TMP + '/t', [14, 15, 16]); have = sorted(int(z) for z in os.listdir(TMP + '/t')); self.assertEqual(have, [14, 15, 16])
        n = sum(len(f) for _, _, f in os.walk(TMP + '/t')); self.assertEqual(n, sum(b - a + 1 for z in idx.values() for r in z.values() for a, b in r))
        z, x, (y0, _) = 16, *next((x, r[0]) for x, r in idx[16].items()); im = cv2.imread(f'{TMP}/t/16/{x}/{y0}.webp', cv2.IMREAD_UNCHANGED); self.assertEqual(im.shape[:2], (512, 512))
        a0, b0, *_ = tiles.level_grid(BOX, 16); s2 = np.s_[(y0 - b0) * 512:(y0 - b0 + 1) * 512, (x - a0) * 512:(x - a0 + 1) * 512]; ok = a[s2] == 255; self.assertLess(np.abs(im[..., 0].astype(float) - g[s2])[ok].mean(), 6)

    def test_two_scan_pieces_make_one_film(self):
        """Film scanned in two overlapping pieces, the second a little turned and shifted, must give the picture the uncut film gives."""
        import cv2, rasterio
        whole = film.read(self.f); M = np.array([[1, .0005, 1200.4], [-.0005, 1, 12.6]]); paths = dict(a=TMP + '/x_a.tif', b=TMP + '/x_b.tif')
        for p, v in ((paths['a'], whole[:, :2100]), (paths['b'], cv2.warpAffine(whole, M, (2000, 2800), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP))):
            with rasterio.open(p, 'w', driver='GTiff', width=v.shape[1], height=2800, count=1, dtype='uint8', tiled=True, compress='deflate') as d:
                d.write(v, 1)
        m = align.On(true_map, align.inverse(M)); q = align.neighbours(paths, 'b', m, BOX, segments=2, say=lambda *_: 0); self.assertEqual(list(q), ['a'])
        off = lambda *c: np.abs(align.apply(q['a']['matrix'], np.array(c, float)) - align.apply(align.inverse(M), np.array(c, float))).max()
        self.assertLess(off([1200, 300], [2100, 300], [1200, 2500], [2100, 2500]), .4); self.assertLess(off([0, 300], [0, 2500]), 1)            # where both scans show the film; far from there
        self.assertEqual(align.neighbours(paths, 'a', true_map, [20.0665, 32.1, 20.0705, 32.11], segments=2), {})            # an area well inside one piece needs no other
        one = [dict(path=self.f, map=true_map, size=(3200, 2800), edges=((0, 200), (0, 2600)), trim=50)]; e = dict(edges=((0, 215), (0, 2585)), trim=50)
        two = [dict(path=paths['b'], map=m, size=(2000, 2800), **e), dict(path=paths['a'], map=align.On(m, align.inverse(q['a']['matrix'])), size=(2100, 2800), **e)]; got = []
        for i, f in enumerate((one, two)):
            tiles.picture(f, BOX, 16, f'{TMP}/two{i}.tif', (0, 255), workers=2)
            with rasterio.open(f'{TMP}/two{i}.tif') as d:
                got.append(d.read().astype(float))
        ok = (got[0][1] > 0) & (got[1][1] > 0); self.assertGreater(ok.sum() / (got[0][1] > 0).sum(), .97); self.assertLess(np.abs(got[0][0] - got[1][0])[ok].mean(), 1.5)

    def test_no_film_no_tile_and_old_tiles_survive(self):
        import rasterio
        a, b, nx, ny, t = tiles.level_grid(BOX, 14)
        with rasterio.open(TMP + '/e.tif', 'w', driver='GTiff', width=nx * 512, height=ny * 512, count=2, dtype='uint8', crs='EPSG:3857', transform=t) as d:
            d.write(np.zeros((2, ny * 512, nx * 512), np.uint8))
        os.makedirs(TMP + '/keep/14/1'); open(TMP + '/keep/14/1/1.webp', 'w').close()
        with self.assertRaises(RuntimeError):
            tiles.cut(TMP + '/e.tif', TMP + '/keep', [14])
        self.assertTrue(os.path.exists(TMP + '/keep/14/1/1.webp'))

    def test_frame_edges(self):
        t, b, _ = film.frame_edges(self.f); self.assertLess(abs(t[1] - 200), 40); self.assertLess(abs(b[1] - 2600), 40)

    def points(self, seed=1, wrong=.05, make=true_map, noise=1.0):
        """Matches as the matcher gives them: 9 x 9 windows of 640 m, 120 each, some few of them wrong. Returns (rows, column and row of every window)."""
        r = np.random.default_rng(seed); P, spots = [], []
        for i in range(81):
            c = np.array([i % 9, i // 9]); g = C0 + ((c - 4.5) * 640 + r.random((120, 2)) * 640) / K; f = make(g) + r.normal(0, noise, g.shape); bad = r.random(120) < wrong; f[bad] += r.normal(0, 60, (bad.sum(), 2))
            P.append(np.c_[g, f, np.ones(120), np.full(120, i), np.zeros(120)]); spots.append(c)
        return np.vstack(P), np.array(spots)
    QUIET = staticmethod(lambda *_: 0)
    def measured(self, P, spots, names=('today',), own=None, strip=False):
        C = acc.cells(P[acc.strong(P)], K); held = acc.pattern(spots[C[:, 5].astype(int)]) == 0; _, pick = acc.choose(C[~held], K, spots, None, strip, say=self.QUIET); return C, held, pick, acc.judge(C, K, spots, pick, None, list(names), own)

    def test_map_is_recovered_and_error_is_honest(self):
        P, spots = self.points(); C, held, pick, (m, sets, used, T, left, e) = self.measured(P, spots); g = C0 + (np.random.default_rng(5).random((500, 2)) - .5) * 5000 / K; true = np.hypot(*acc.ground_error(m, g, true_map(g), K).T)
        self.assertLess(np.median(true), .4); self.assertGreater(e['stated_error']['median_m'], np.median(true) * .8); self.assertGreater(e['stated_error']['p95_m'], np.percentile(true, 95) * .8)      # what we report is not flattering
        self.assertTrue((sets[held] == 0).all() and not (sets[~held] == 0).any()); self.assertEqual(e['checkpoint_error']['windows'], len(set(C[held, 5]))); self.assertGreater(held.mean(), .12); self.assertLess(held.mean(), .28)

    def test_held_back_windows_reach_nothing_they_judge(self):
        """Film moved by 10 m only where windows are held back: the choice stays the same and the error found there is those 10 m."""
        P, spots = self.points(wrong=0); a = self.measured(P, spots); Q = P.copy(); h = acc.pattern(spots[Q[:, 5].astype(int)]) == 0; Q[h, 2] += 10 / .8; b = self.measured(Q, spots)
        self.assertEqual(a[2], b[2]); self.assertAlmostEqual(b[3][5]['checkpoint_error']['median_m'], 10, delta=.5); self.assertGreater(b[3][5]['stated_error']['median_m'], 9)

    def test_a_dense_window_counts_no_more_than_a_thin_one(self):
        E = np.r_[np.tile([[1.0, 0]], (90, 1)), np.tile([[5.0, 0]], (5, 1)), np.tile([[5.0, 0]], (5, 1))]; w = np.r_[np.zeros(90), np.ones(5), np.full(5, 2)]; self.assertEqual(acc.stats(E)['median_m'], 1); self.assertEqual(acc.stats(E, w)['median_m'], 5)

    def test_thin_windows_are_not_evidence(self):
        P, _ = self.points(); thin = np.r_[P[P[:, 5] == 0][:29], P[P[:, 5] == 1]]; self.assertEqual(set(thin[acc.strong(thin), 5]), {1.0})

    def test_strip_camera_wobble_is_followed(self):
        """A strip camera's film with a slow drift along the strip: the map that may follow it is chosen and is much better."""
        def make(g):
            f = true_map(g); return f + np.stack([0 * f[:, 0], 9 * np.sin(f[:, 0] / 700)], 1)
        P, spots = self.points(make=make, wrong=.02); plain, strip = self.measured(P, spots), self.measured(P, spots, strip=True); self.assertTrue(strip[2]['along']); self.assertLess(strip[3][5]['every_window_in_turn']['rmse_m'], .6 * acc.judge(plain[0], K, spots, dict(order=2, terrain=False, smooth=None, along=None), None, ['today'], None)[5]['every_window_in_turn']['rmse_m'])

    def test_a_borrowed_reference_brings_its_own_error(self):
        P, spots = self.points(wrong=0); P[:, 6] = 1; e = self.measured(P, spots, ('today', 'x-1976-01'), lambda n: dict(median_m=3.0, p95_m=6.0, rmse_m=4.0))[3][5]
        self.assertAlmostEqual(e['stated_error']['median_m'], np.hypot(3, e['every_window_in_turn']['median_m']), delta=.1); self.assertGreater(e['stated_error']['p95_m'], 6)

    def test_verdict_needs_enough_evidence(self):
        good = lambda n, m=1.0: dict(windows=n, points=9 * n, median_m=m, p95_m=2 * m, reference='x-1976-01'); lim = dict(median_m=2.5, p95_m=8.0)
        def v(**c):
            return validate.verdict(dict(stated_error=dict(median_m=1.0, p95_m=3.0), checks=dict(dict(tiles=dict(ok=True)), **c)), lim)[0]
        self.assertEqual(v(against_todays_picture=good(20)), 'passed'); self.assertEqual(v(against_todays_picture=good(2)), 'not judged'); self.assertEqual(v(against_todays_picture=good(20, 3.0)), 'failed'); self.assertEqual(v(against_todays_picture=good(4, 3.0)), 'failed')      # little evidence against it still counts
        self.assertEqual(v(against_todays_picture=good(2), against_a_checked_date=good(12)), 'passed'); self.assertEqual(v(against_todays_picture=good(2), against_a_checked_date=good(5)), 'not judged'); self.assertEqual(v(against_todays_picture=good(20), tiles=dict(ok=False)), 'failed')
        self.assertEqual(v(against_todays_picture=good(2), read_by_eye=dict(read=9, median_m=1.9)), 'passed'); self.assertEqual(v(against_todays_picture=good(20), read_by_eye=dict(read=9, median_m=6.0)), 'failed')
        self.assertEqual(v(against_todays_picture=good(2), read_by_eye=dict(read=2, median_m=6.0)), 'not judged')      # two spots say nothing
        self.assertEqual(v(against_todays_picture=good(2), against_a_checked_date=good(12), read_by_eye_on_a_checked_date=dict(read=9, median_m=6.0)), 'failed'); self.assertEqual(v(against_todays_picture=good(2), read_by_eye_on_a_checked_date=dict(read=9, median_m=2.1)), 'passed')

    def test_a_few_points_cannot_fail_a_layer_by_their_worst_one(self):
        lim = dict(median_m=2.5, p95_m=8.0); few, many = (dict(windows=n, points=9 * n, median_m=1.1, p95_m=18.6, reference='x-1976-01') for n in (4, 20)); far = dict(windows=56, points=776, median_m=1.3, p95_m=3.0, reference='x-1976-01')
        rec = lambda **c: dict(stated_error=dict(median_m=1.8, p95_m=6.3), checks=dict(tiles=dict(ok=True), **c)); q = validate.settle(rec(against_todays_picture=few, against_a_checked_date=far), lim)
        self.assertEqual(q['verdict'], 'passed'); self.assertEqual(q['error_for_readers'], dict(median_m=1.8, p95_m=6.3)); self.assertEqual(validate.settle(rec(against_todays_picture=many), lim)['verdict'], 'failed')

    LIM = dict(median_m=2.5, p95_m=8.0)
    GOOD, BAD, THIN = dict(windows=40, points=500, median_m=.8, p95_m=2.0), dict(windows=40, points=500, median_m=4.0, p95_m=12.0), dict(windows=3, points=20, median_m=1.0, p95_m=2.0)

    @contextlib.contextmanager
    def dates(self, today, beside):
        """A made-up place whose dates measure as told: today[layer] against today's picture, beside(a, b) film against film."""
        d = tempfile.mkdtemp(dir=TMP) + '/'; asked = []
        with put(pl, LAY=d + '{}/{}.json', MAN=d + '{}.json'), put(validate, picture_of=lambda r, i: f'/x/{i}.tif', tiles_ok=lambda r, i: dict(ok=True), between=lambda r, a, b, w=4: dict(other=b, points=0, windows=0),
                edition=lambda r, i, s, w=4: asked.append(i) or dict(today[i], reference=s), date=lambda r, a, b, w=4: dict(beside(a, b), reference=b)):
            for i in today:
                reg.write_json(pl.LAY.format('x', i), dict(id=i, date=i[2:6], picture=dict(sha256='picture of ' + i), stated_error=dict(median_m=1.5, p95_m=5.0)))
            r = dict(id='x', reference=dict(site='now'), layers=[dict(id=i) for i in today]); yield r, asked, lambda **k: {i: c['verdict'] for i, c in validate.run(r, say=self.QUIET, **k).items()}

    def test_a_verdict_falls_with_the_date_it_rests_on(self):
        T = {'x-1966-01': self.THIN, 'x-1976-08': self.GOOD}; a, b = T
        with self.dates(T, lambda *_: self.GOOD) as (r, asked, run):
            self.assertEqual(run(), {a: 'passed', b: 'passed'}); T[b] = self.BAD; self.assertEqual(run(only=[b], force=True), {b: 'failed'}); self.assertEqual(run(), {a: 'not judged', b: 'failed'}); self.assertEqual(run(), {a: 'not judged', b: 'failed'})
            q = json.load(open(pl.LAY.format('x', a)))['checks']; self.assertFalse(q['passed']); self.assertEqual(q['confidence'], 'none'); T[b] = self.GOOD; self.assertEqual(run(only=[b], force=True), {b: 'passed'}); self.assertEqual(run(), {a: 'passed', b: 'passed'})
            z = json.load(open(pl.LAY.format('x', b))); z['picture']['sha256'] = 'another picture'; reg.write_json(pl.LAY.format('x', b), z); self.assertEqual(validate.witnesses(r, say=self.QUIET), [a]); self.assertEqual(json.load(open(pl.LAY.format('x', a)))['checks']['verdict'], 'not judged')
            self.assertEqual(run(), {a: 'passed', b: 'passed'}); asked.clear(); self.assertEqual(run(), {a: 'passed', b: 'passed'}); self.assertEqual(asked, [])      # settled again, and nothing measured twice

    def test_a_date_read_by_eye_falls_with_its_witness_too(self):
        T = {'x-1966-01': self.THIN, 'x-1976-08': self.GOOD}; a, b = T
        with self.dates(T, lambda *_: self.THIN) as (r, _, run):
            self.assertEqual(run(), {a: 'not judged', b: 'passed'}); z = json.load(open(pl.LAY.format('x', a))); z['checks']['read_by_eye_on_a_checked_date'] = dict(read=9, median_m=2.0, p90_m=3.0, reference=b, other_sha256='picture of ' + b, picture_sha256='picture of ' + a); validate.settle(z, self.LIM)
            reg.write_json(pl.LAY.format('x', a), z); self.assertEqual(z['checks']['verdict'], 'passed'); self.assertEqual(run(), {a: 'passed', b: 'passed'}); T[b] = self.BAD; run(only=[b], force=True); self.assertEqual(run(), {a: 'not judged', b: 'failed'})

    def test_the_date_that_shares_enough_is_the_witness(self):
        T = {'x-1966-01': self.THIN, 'x-1970-01': self.GOOD, 'x-1976-08': self.GOOD}; much = {'x-1970-01': dict(self.GOOD, windows=10, points=40), 'x-1976-08': dict(self.GOOD, windows=9, points=60)}
        with self.dates(T, lambda _, b: much[b]) as (_, _, run):
            self.assertEqual(set(run().values()), {'passed'}); self.assertIn('x-1976-08', json.load(open(pl.LAY.format('x', 'x-1966-01')))['checks']['judged_on'])

    def test_what_readers_are_told_and_how_sure_that_is(self):
        rec = lambda names=('today',), **c: validate.settle(dict(stated_error=dict(median_m=1.5, p95_m=3.0), alignment=[dict(matched_against=list(names))], checks=dict(tiles=dict(ok=True), **c)), self.LIM); eye = lambda n: dict(read=n, median_m=2.4, p90_m=4.0)
        q = rec(against_todays_picture=self.GOOD, read_by_eye=eye(9)); self.assertEqual((q['confidence'], q['error_for_readers']), ('high', dict(median_m=1.5, p95_m=3.0)))
        q = rec(against_todays_picture=self.THIN, read_by_eye=eye(9)); self.assertEqual((q['confidence'], q['error_for_readers']), ('medium', dict(median_m=2.4, p95_m=4.0)))      # the eye alone decides, so its figure is told
        on = dict(self.GOOD, reference='x-1976-08'); self.assertEqual(rec(against_todays_picture=self.THIN, against_a_checked_date=on)['confidence'], 'medium')
        self.assertEqual(rec(('today', 'x-1976-08'), against_todays_picture=self.THIN, against_a_checked_date=on)['confidence'], 'low'); self.assertEqual(rec(('today', 'x-1976-08'), against_todays_picture=self.THIN, against_a_checked_date=on, read_by_eye_on_a_checked_date=eye(9))['confidence'], 'medium')      # judged on what it was lined up with

    def test_new_pairs_are_never_scored_as_old_ones(self):
        d = tempfile.mkdtemp(dir=TMP) + '/'; i = 'x-1976-08'; key = d + 'key.json'; spots = d + 'spots.json'; json.dump([], open(spots, 'w')); region = dict(id='x', reference=dict(site='now'), pilot_bbox=BOX)
        with put(pl, LAY=d + '{}/{}.json'), put(reg, load=lambda _: region, land=lambda _: None), contextlib.redirect_stdout(io.StringIO()):
            reg.write_json(pl.LAY.format('x', i), dict(id=i, picture=dict(sha256='new'))); json.dump({i: dict(picture_sha256='old', points=[])}, open(key, 'w'))
            with self.assertRaises(SystemExit):
                blind.make('x', d + 'pairs', key, spots=spots)
            os.makedirs(f'{d}pairs/{i}', exist_ok=True); json.dump([], open(f'{d}pairs/{i}/answers-a.json', 'w'))
            with self.assertRaises(SystemExit):
                blind.make('x', d + 'pairs', d + 'another.json')

    def test_a_missing_package_is_said_and_not_waited_for(self):
        from . import __main__ as cli
        def none():
            raise ModuleNotFoundError("No module named 'kornia'", name='kornia')
        with put(match, net=none), self.assertRaises(ModuleNotFoundError) as c:
            align._pool(wants_the_matcher, [1, 2, 3], 2, print)
        self.assertEqual(c.exception.name, 'kornia'); build = lambda *_: none()
        with put(pl, build=build, MAN=TMP + '/none-{}.json'), put(reg, load=lambda _: dict(id='x', layers=[dict(id='x-1976-08')])), put(sys, argv=['x', 'process', '--region', 'x']), self.assertRaises(ModuleNotFoundError):
            cli.main()

    def test_short_names(self):
        self.assertEqual([reg.ident(n) for n in ('Al Bayda', 'Benghazi', 'Ras al-Hilal', 'Jalal Town')], ['bayda', 'benghazi', 'ras-al-hilal', 'jalal-town'])

    def test_water_is_no_evidence(self):
        rng = np.random.default_rng(2); grey = np.r_[rng.uniform(90, 200, 300), rng.uniform(12, 24, 40)]; self.assertEqual((~acc.dry(grey)).nonzero()[0].tolist(), list(range(300, 340)))      # dark places go, whatever their error
        self.assertTrue(acc.dry(rng.uniform(90, 200, 50)).all()); self.assertEqual(len(acc.dry([])), 0)                                                                                          # a town without water loses nothing

    def test_the_same_scan_starts_alike_every_time(self):
        """Several windows of a scan would do as a start: the likeliest one must win, not the one whose helper happens to finish first."""
        from affine import Affine
        old = align._probe, align._worker; g = np.zeros((600, 600), np.uint8); g[::7] = 200; r = types.SimpleNamespace(g=g, t=Affine(16 / K, 0, C0[0] - 4800 / K, 0, -16 / K, C0[1] + 4800 / K)); m = align.Poly(1).fit(np.array([[0, 0], [1, 0], [0, 1.]]) + C0, np.array([[0, 0], [1, 0], [0, 1.]])).dump(); align._G['start'] = m
        try:
            align._probe, align._worker = slow_first, lambda n: None; q = [align.locate(dict(a=self.f), [('x', r, r)], tuple(C0), 3.2, turns=(0,), n=512, workers=3, say=self.QUIET)[2:4] for _ in range(3)]
            self.assertEqual(q, [(100, 2)] * 3)
        finally:
            align._probe, align._worker = old

    def test_half_sharp_level_finds_every_windows_own_shift(self):
        """Pairs with a common map that is 9 pixels off, one window that is off by 6 more, one that shows nothing."""
        from affine import Affine
        t = Affine(1 / K, 0, C0[0], 0, -1 / K, C0[1]); main = types.SimpleNamespace(t=t, halve=lambda n: types.SimpleNamespace(t=t * Affine.scale(n))); sp = [(i % 5 * 640, i // 5 * 640) for i in range(25)]; rng = np.random.default_rng(4)
        def pool(fn, jobs, workers, done):
            for i, xy, n in reversed(jobs):
                g = np.array([main.halve(2).t * tuple(v) for v in np.array(xy) + rng.random((n // 8, 2)) * n]); f = true_map(g) + (6.0 * (i == 7), 0) + rng.normal(0, .5, g.shape); done((i, [] if i == 12 else np.c_[g, f, np.ones(len(g)), np.full(len(g), 99), np.zeros(len(g))].tolist()))
        old, align._pool = align._pool, pool; keep = TMP + '/half.json'; ref = [('today', '', (0, 0), '')]; far = align.Moved(true_map, (9, 0))
        try:
            m, own, nothing = align.half_sharp(ref, main, sp, far, 640, lambda level, i, xy, n: (i, xy, n), keep, 1, self.QUIET); self.assertEqual(nothing, {(12, 'today', '')}); self.assertNotIn(12, own)
            c = np.array([t * (x + 320, y + 320) for x, y in sp]); off = lambda i: np.hypot(*(m(c[i:i + 1])[0] + own[i] - true_map(c[i:i + 1])[0] - (6.0 * (i == 7), 0))); self.assertLess(max(off(i) for i in own), .6); self.assertGreater(own[7][0], 5)
            align._pool = None; again = align.half_sharp(ref, main, sp, far, 640, None, keep, 1, self.QUIET); self.assertEqual(again[1:], (own, nothing)); np.testing.assert_allclose(again[0](c), m(c))      # taken up from the file
            with self.assertRaises(TypeError):                 # a reference was remade: the level is done again (here without a pool, so it stops)
                align.half_sharp([('today', '', (0, 0), 'remade')], main, sp, far, 640, lambda level, i, xy, n: (i, xy, n), keep, 1, self.QUIET)
        finally:
            align._pool = old

    def test_weights_given_to_a_fit_are_kept(self):
        g = np.random.default_rng(3).random((60, 2)) * 100; f = g + np.where(np.arange(60)[:, None] < 40, 0, .5); w = np.where(np.arange(60) < 40, 1, 1000.); self.assertGreater(np.median(align.Poly(1).fit(g, f, w)(g) - g), .45)

    def test_a_stopped_run_is_taken_up_and_a_remade_reference_is_not(self):
        p = TMP + '/w.jsonl'; line = lambda i, n, v: json.dumps(dict(window=i, name=n, version=v, pairs=[[1, 2, 3, 4, 1]])); open(p, 'w').write('\n'.join([line(0, 'today', ''), line(1, 'x-1976-01', 'old'), line(2, 'x-1976-01', 'new'), line(3, 'today', '')[:30]]))
        refs = [('today', '', (0, 0), ''), ('x-1976-01', '', (0, 0), 'new')]; self.assertEqual(set(align.taken_up(p, refs)), {(0, 0), (2, 1)}); open(p, 'a').write(line(3, 'today', '') + '\n'); self.assertEqual(set(align.taken_up(p, refs)), {(0, 0), (2, 1), (3, 0)})

    def test_plan_takes_the_better_camera_and_the_newest_date_first(self):
        W = [20.0, 32.0, 20.1, 32.1]; f = lambda i, d, cam, x0, x1, **k: dict(dict(entityId=i, date=d, dataset='declassiii', camera=cam, free=True, resolution='2 to 4 feet', footprint=[[x0, 31.9], [x1, 31.9], [x1, 32.2], [x0, 32.2], [x0, 31.9]]), **k)
        S = [f('A1', '1979-05-05', 'A', 20.0, 20.06), f('F1', '1979-05-05', 'F', 19.9, 20.2), f('A2', '1971-06-20', 'A', 19.9, 20.05), f('A3', '1971-06-20', 'A', 20.04, 20.2), f('C', '1980-01-01', 'A', 19.9, 20.2, resolution='20 to 30 feet'), f('N', '1981-01-01', 'A', 19.9, 20.2, free=False), f('E', '1982-01-01', 'A', 20.0, 20.03)]
        q = plan.frames(S, W); self.assertEqual([(v['month'], sorted(v['scenes'])) for v in q], [('1979-05', ['F1']), ('1971-06', ['A2', 'A3'])]); self.assertEqual([v['month'] for v in plan.frames(S, W, end='1975')], ['1971-06'])

    def test_download_goes_on_after_a_frame_that_fails(self):
        from . import __main__ as cli, acquire
        seen = []; old = reg.load, acquire.acquire, acquire.record, sys.argv
        def one(e):
            seen.append(e)
            if e == 'B':
                raise SystemExit('no free scan')
        try:
            reg.load = lambda i: dict(id=i, layers=[dict(id='x-1976-01', scenes=['C', 'B']), dict(id='x-1979-01', scenes=['A'])]); acquire.acquire, acquire.record, sys.argv = one, lambda: seen.append('record'), ['x', 'acquire', '--region', 'x']
            with self.assertRaises(SystemExit) as c, contextlib.redirect_stdout(io.StringIO()):
                cli.main()
            self.assertEqual((seen, c.exception.code), (['A', 'B', 'C', 'record'], 1))
        finally:
            reg.load, acquire.acquire, acquire.record, sys.argv = old

    def test_ground_error_is_in_true_metres(self):
        g = C0 + np.array([[0, 0], [900, -700]]); moved = g + np.array([3.0, -4.0]) / K; np.testing.assert_allclose(acc.ground_error(true_map, g, true_map(moved), K), [[3, -4], [3, -4]], atol=.02)

    def test_manifest_resumes(self):
        old, pl.MAN = pl.MAN, TMP + '/m-{}.json'; n = []; o = TMP + '/out'
        try:
            m = pl.Manifest('x'); fn = lambda: n.append(1) or open(o, 'w').close(); self.assertTrue(m.run('t', [1], [o], fn)); self.assertFalse(pl.Manifest('x').run('t', [1], [o], fn)); self.assertTrue(pl.Manifest('x').run('t', [2], [o], fn)); self.assertEqual(len(n), 2)
            def bad(): raise ValueError('no')
            with self.assertRaises(ValueError):
                m.run('u', [1], [o], bad)
            self.assertEqual(json.load(open(m.path))['tasks']['u']['state'], 'failed'); os.remove(o); self.assertTrue(pl.Manifest('x').run('t', [2], [o], fn))
        finally:
            pl.MAN = old

    def test_expected_place_on_film(self):
        fp = [[19.395, 32.031], [20.37, 31.935], [20.402, 32.099], [19.407, 32.197], [19.395, 32.031]]; e, w = align.expected(fp, 20.38, 32.05, 0, 4), align.expected(fp, 19.42, 32.1, 0, 4); self.assertGreater(e, 3.7); self.assertLess(w, .3); self.assertAlmostEqual(align.expected(fp, 20.38, 32.05, 2, 4), 4 - e, 6)

if __name__ == '__main__':
    unittest.main()
