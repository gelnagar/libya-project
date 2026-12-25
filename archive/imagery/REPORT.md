# Historical satellite pictures: the Benghazi pilot and the way for all of Libya

December 2026. 4 dates of declassified American film now lie under Benghazi, 1966, 1976, 1979, 1984, on 29.7 km² of land each (25 km² were asked for). Before, the site had no historical picture of the city. The same commands work for any place in Libya, and nine cities are set up.

Before and after, the same place on the map, every pin where it was:

![Benghazi on the map before, and with the 1966 picture](reports/benghazi/before-after.jpg)

| Date | Satellite | Typical error | 95% within | Judged on | Film pixel on the ground | Sharpest map zoom |
|---|---|---|---|---|---|---|
| 1966-01-21 | KH-7 GAMBIT | 1.98 m | 6.3 m | benghazi-1976-08, which passed on today's picture | 0.82 m | 18 |
| 1976-08-28 | KH-9 HEXAGON | 1.09 m | 4.41 m | today's picture | 0.82 m | 17 |
| 1979-04-30 | KH-9 HEXAGON | 0.95 m | 4.16 m | today's picture | 0.81 m | 17 |
| 1984-07-11 | KH-9 HEXAGON | 1.19 m | 4.83 m | today's picture | 0.92 m and 0.90 m | 17 |

The error is the worst figure any measurement found, against the picture the map shows today. 1966 shares too little with today's city, so it is measured against 1976, and that date's own error is added. Agents who read the same corners by eye, without knowing by how much the film had been moved, came to 1.4 to 2.2 m; such a reading is itself good to about 2 m. Today's picture is only known to about 2 to 5 m, so nothing here is claimed to be better than that on the ground.

## What was asked for, and where it is

| | |
|---|---|
| Audit of the old way | [AUDIT.md](AUDIT.md), every point in full in [audit-details.json](audit-details.json) |
| Recommendations, in order, with what was measured | below |
| The pipeline, its commands and how to add a place | [scripts/imagery/README.md](../../scripts/imagery/README.md) |
| Search and download from the USGS archive | `discover.py`, `acquire.py`; one download per scan into the `usgs-scenes` release |
| Work spread over many machines | `.github/workflows/imagery-process.yml`: one machine per date, one last job that writes |
| Before and after | the picture above, and [the same film the old way and the new way](reports/benghazi/old-and-new-1983.jpg) |
| Pilot pictures | `public/maps/benghazi-*`, one record per date in [layers/benghazi](layers/benghazi) |
| Map of what is covered, and map of the film's real sharpness | [coverage](reports/benghazi/coverage.png), [sharpness](reports/benghazi/resolution.png) |
| How exact it is, and how sure that is | [reports/benghazi](reports/benghazi/README.md); every matched point in [control/benghazi](control/benghazi) |
| Register of every free scene over Libya | [registry.json](registry.json); search with `scripts/libya-imagery registry --near 20.06,32.11` |
| What is running, done and left | `scripts/libya-imagery status --region benghazi --watch`, from the [manifest](manifest/benghazi.json) |
| Old against new, measured | below, in full in [benchmarks.json](benchmarks.json) |
| Tests | `scripts/imagery/test_imagery.py` (made-up film with a known answer), `scripts/test-imagery.mjs` (files and browser) |
| What all of Libya would take | below, in full in [estimate.json](estimate.json) |

## Old way against new way

Measured on one machine with 4 processor cores, 16 GB of memory, no graphics card; each run alone on the machine.

**The same film and the same ground** (KH-9 HEXAGON, 13 August 1983, Tripoli, 25.52 km² of land), measured with the same ruler against today's picture, whole windows, nothing left out:

| | Old way (on the site today) | New way |
|---|---|---|
| Typical error | 1.86 m | 1.13 m |
| 95% within | 15.54 m | 3.65 m |
| Worst point | 25.51 m | 8.04 m |
| Error its record states | about 8 m | 1.25 m, 95% within 4.39 m |
| Film to finished tiles, same window | 42 s, 223 tiles, 5.0 MB | 11 s, 219 tiles, 9.0 MB |

![Three of the weakest spots of the 1983 layer that is on the site now, beside today's map and the same film the new way](reports/benghazi/old-and-new-1983.jpg)

Three of the weakest spots of the present 1983 layer, chosen because they are weak: left the layer on the site now, in the middle the map today, right the new way. The streets of the old layer lie 15 to 20 m too far west there. Elsewhere it is far better: half of its points lie within 1.86 m.


**Benghazi, four dates from raw film to tiles:** 33 minutes for 135.8 km² (14.7 s per km², all four cores 88% busy, at most 6.4 GB of memory). The independent checks took 24 minutes more.

**The same on another machine:** GitHub's machine made 1979 again from the raw film, with nothing carried over and everything matched and checked anew. It found 21,208 matches (here 21,207), its picture lies within 1 cm of this one, and the error is the same, 0.95 m and 4.16 m. That took 23 minutes, checks included.

**Downloads:** 5 scenes, 14.3 GB, 32 requests to the archive, none fetched twice. The old way kept no scans and fetched the whole frame again for every change.

**How many matchers side by side:** 1 with 4 cores each: 12.3 windows a minute, 1.8 GB; 2 with 2 cores each: 13.4 windows a minute, 3.7 GB; 4 with 1 core each: 14.7 windows a minute, 7.3 GB.

**In the browser**, the same 13 views of the 1983 Tripoli layer, 40 ms added to every answer:

| | Old site | New site |
|---|---|---|
| Tiles asked for | 112 | 116 |
| of them not there | 6 | 0 |
| Data | 3.9 MB | 4.0 MB |
| Until a view is complete (typical / slowest) | 202 / 257 ms | 206 / 299 ms |
| First opening of the site | 56 requests, 1.75 MB | 56 requests, 1.72 MB |

So the site is no faster than before, and not noticeably slower. What is gone: 6 requests for tiles that do not exist, and 2 of the 13 views that stayed without the old picture.

## Recommendations, in order

| | What | Why, as measured | Risk |
|---|---|---|---|
| 1 | Publish the Benghazi dates | 4 dates, each checked by routes the fit never saw | Low: no pin, record or older picture changes. The map's code changes a little (list by city, "loading" and "no picture here", credit line); every browser test passes |
| 2 | Delete the 4,547 empty tiles of the older layers | They show nothing and take 4,547 of the 20,000 files the site may have; room for about 21 more city dates | None for what people see; changes published files, so it is your decision |
| 3 | Run the other eight cities, 1970s and 1980s first, then the 1960s | 23 more dates of free, sharp film; about 6 machine hours for all nine | Each date is checked before the map offers it |
| 4 | Redo the six older Tripoli layers the new way | Typical error 1.86 m to 1.13 m, 95% from 15.54 m to 3.65 m on the 1983 film | They cover more ground; keep the old ones until the new pass |
| 5 | Move the tiles to a file store before going past about 24 more dates | 18,903 of 20,000 files are in use | A new service to look after |
| - | Not worth it now | The older CORONA film (coarser), one large tile archive (the host does not serve parts of files), compressing the old tiles again (about 1 dB) | |

## All of Libya

144 free frames as sharp as these exist, on 48 dates. They show 270,216 km² at least once, 17% of the country; for the rest there is only Landsat or coarser film. The scans are 568 GB.

| | Area | Machine time | On 20 cloud machines | Tiles |
|---|---|---|---|---|
| The nine city windows, every date (27 pictures) | 915 km² | 6 h | 0.3 h | 5,858 files, 0.3 GB |
| Everything once | 270,216 km² | 1,771 h | 88.6 h | 1,729,382 files, 89.7 GB |
| Everything, every date | 402,976 km² | 2,642 h | 132.1 h | 2,579,048 files, 133.8 GB |

The city windows fit the present set-up once the empty tiles are gone. Whole-country coverage does not: it needs a file store. The other cities have not been run, so their figures are worked out from Benghazi's; desert needs less work per km².

## What is not certain

- Today's picture, which everything is measured against, may itself be 2 to 5 m off on the ground.
- Buildings lean away from the camera. In 1966 the roofs of the Berka barracks lie about 12 m south-west of where they stood.
- Where old film shares little with today's city the error rests on fewer places; the [report](reports/benghazi/README.md) shows which.
- Only Benghazi has been through every step. The way is ready for the other cities, not proven there.
