# Old satellite film, for any place in Libya

Turns declassified USGS film (KH-7 GAMBIT, KH-9 HEXAGON; CORONA can be added) into dated map layers, with the error measured where the fit had not looked. A new place is a small settings file, not new code.

To run it on your own machine, once: `pip install -r scripts/imagery/requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu` (Python 3.12 or newer). On GitHub nothing needs installing.

## Add a place

1. `python3 -m scripts.imagery plan --region Tobruk --area-km2 25 --write`
   makes the settings file `archive/imagery/regions/tobruk.json`: the window that holds the most pins, how built up it is, and the free scenes that cover it. Without `--write` it only shows the plan. Nine cities are there already.
   - A town that is a place on the map is found by its name; the search then covers about 13 x 13 km around it. For anything else give the area to search: `--bbox west,south,east,north` or `--geojson area.json` (any shape, a district too). The working window is chosen **inside** that area, so another area can give another window.
   - `--from 1965 --to 1975` limits the dates. "No free sharp frame covers this window" then means just that: no film of those years, not an error.
   - A layer list that is already in the file is never changed. To take a new one, empty `layers` in the file first.
2. Read the file. Delete the dates you do not want. What the entries mean:

   | Entry | Meaning |
   |---|---|
   | `bbox` | the area searched: west, south, east, north, in degrees |
   | `area` | only with `--geojson`: the exact shape; nothing outside it is counted |
   | `centre`, `centre_source` | only for a town found by name: its middle and where that comes from. Not needed otherwise |
   | `pilot_bbox`, `area_km2` | the working window, and the square kilometres of **land** in it (sea is not counted) |
   | `layers` | one per date: `id`, `title` (readers see it), `scenes` (USGS numbers), `level`: 17 gives the sharpest tiles (for KH-7), 16 is enough for KH-9. Optional: `remark`, a sentence readers see |
   | `reference` | `match`: the picture the film is lined up with, an Esri edition of 2014, because old film resembles it more. `site`: the edition the map shows today. How far the two lie apart here is measured at the first `process` and written as `offset_m` |
   | `land_use` | how built up the window is today (for information; ESA WorldCover 2021) |
   | `far_points`, `lean`, `detail_at` | written by hand after looking at the result; the report uses them |
3. Put the scene numbers in `archive/imagery/acquire-queue.txt` and push the work branch. GitHub downloads each scene once into the shared cache (the `usgs-scenes` release). USGS keys exist only there.
4. Put `tobruk <layer>` lines in `archive/imagery/process-queue.txt` and push. GitHub aligns every layer on its own machine, checks it, and one last job writes the results into the branch. (`tobruk <layer> again` matches and checks a layer anew.) It never runs on `main`. **Start with the 1970s; queue the 1960s after those are in**, because old film is found and matched far better against other old film than against today's city.
5. Read each layer's `verdict` (`status --region tobruk`), look at the pictures, run `node scripts/test-imagery.mjs`, then merge. Only a layer that **passed** is offered on the map. `not judged` means there was too little to go by: have it read by eye (`blind.py`) before anyone relies on it.

On one machine the same is: `process`, `validate`, `export` with `--region tobruk`. `status --region tobruk --watch` shows what is running every ten seconds (without `--region` it lists every place), `registry --near 23.96,32.08` searches every free scene, `estimate` works out what more would take. All options: `python3 -m scripts.imagery --help`. `scripts/libya-imagery` is a short form of `python3 -m scripts.imagery` that works from any folder.

## What happens to a frame

| Step | What it does | File |
|---|---|---|
| discover | searches the USGS catalogue, page by page, with a pause between requests | `discover.py`, `usgs_api.py` |
| acquire | downloads once, checks size and checksum, stores lossless copies cut into blocks | `acquire.py` |
| locate | finds the place on the film with no hand-made points; a chance likeness fails a second look at 8 m; the same scan always starts from the same spot | `align.py` |
| match | compares 640 m windows with a 2014 picture, then with this place's finished film where the city changed too much (never two layers with each other in a circle). First at 2 m a pixel, which gives every window its own small shift and shows where there is nothing alike; then at 1 m, only where the first look found something | `align.py`, `match.py` |
| fit | film position = polynomial + ground height, plus a smooth correction (local, or along the strip for KH-7) only where windows left out of the fit say it is better | `accuracy.py` |
| picture | resamples the scan **once**, straight to the finished grid, without loss | `tiles.py` |
| tiles | cuts every zoom from that lossless picture; empty tiles are not written | `tiles.py` |
| validate | checks the finished picture by other routes than the one that made it | `validate.py`, `blind.py` |
| export | national registry, coverage outlines, the map's layer list | `export.py` |

## Rules every layer is held to

- A 640 m window counts only with at least 30 agreeing matches: of those with fewer, one in six was more than 6 m wrong. Every window counts the same, however many points it holds.
- Points on water never count, neither for fitting nor for checking. Through calm water old film shows the sea floor, and that shifts by 10 m when the camera looks at a slant. The film's own darkness decides what is water, not today's map (quays were built since), and never how far off a point is.
- One window in five is set aside before anything is fitted or chosen. The others then take their turn at being left out. The stated error is the worse of the two; where film was matched with another film, that film's own error is added.
- Only then is the map fitted once more with every window, and the finished picture is checked again by other routes: other windows, today's edition of the picture, other dates, a reader's eye (`validate.py`).
- A layer passes with a typical error of at most 2.5 m and 95% within 8 m, and only with enough evidence: 8 windows and 50 points in common with today's picture, or with a date that has them. With less than that, a typical error over the limit still fails a layer, but a 95% figure does not: from so few points it is only the worst one. What readers see is the worst figure measured, rounded up. Reading by eye is only good to about 2 m itself: it is listed, it can fail a layer, and its figure is told where the layer rests on it alone.
- A layer judged on another date stands only as long as that date does: if that one is remade or fails, the verdict falls with it until another date stands in. A layer that was also lined up with the date it is judged on is marked `confidence: low`, unless at least 8 places were read by eye as well.
- Every point further off than 8 m is listed in the layer's record (`far_points`). **Look at each one** (`report --region <id>` shows them) and write in the region file, under `far_points`, what it was: a quay rebuilt since, a tower that leans, or a real fault.
- The error is **relative to the picture the map shows today**. That picture itself is only known to about 2 to 5 m, so no layer may claim better than that on the ground.
- Tall buildings lean on film, away from the camera: in Benghazi usually 1 to 5 m, about 12 m in the 1966 frame, which was taken at a slant. That is real and is not corrected. Say so in the layer's `remark` in the region file; readers see it.
- Nothing is filled in. Where there is no film there is no tile, and the map says "no picture here".
- Pins are never moved to suit a picture.

## Stopping and starting again

Everything done is written down as it happens (`archive/imagery/manifest/<region>.json`; each matched window in the cache folder). Run the same command again and it carries on. A step runs again only if what it was made from has changed. `--force` redoes a layer.

## Limits worth knowing

- **Files:** the account behind the public address takes 20,000 files. A 25 km² layer is about 220 files (about 800 at the sharpest level). Larger areas need a file store (`tileBase` in `public/data/config.js`).
- **`scripts/prune-hi-tiles.py` belongs to the older Tripoli layers.** It now stops rather than delete published tiles.
- One matcher per processor core, one thread each: measured about a fifth faster than one matcher on all four cores. Each takes about 2 GB of memory.
- Tests: `python3 -m unittest scripts.imagery.test_imagery` (made-up film with a known answer) and `node scripts/test-imagery.mjs` (files and browser).
