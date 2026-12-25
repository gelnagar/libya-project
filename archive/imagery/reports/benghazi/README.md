# Benghazi: accuracy, coverage and resolution

Written by `python3 -m scripts.imagery report --region benghazi` from the layer records; do not edit by hand.

4 of 4 dates passed every check. Each covers 29.73 to 29.75 km² of land inside the window [20.046, 32.054, 20.088, 32.131]. None of the site's other historical layers reaches this window, so all of it is new.

| Date | Typical error | 95% within | Verdict | Judged on |
|---|---|---|---|---|
| 1966-01-21 | 1.98 m | 6.3 m | passed | benghazi-1976-08, which passed on today's picture |
| 1976-08-28 | 1.09 m | 4.41 m | passed | today's picture |
| 1979-04-30 | 0.95 m | 4.16 m | passed | today's picture |
| 1984-07-11 | 1.19 m | 4.83 m | passed | today's picture |

This is what the site tells readers (rounded up): the worst figure that any measurement below found. What was read by eye is listed further down; it is only good to about 2 m itself.

![Coverage and matched windows](coverage.png)

The pale ground here and "today" in the other pictures: Esri World Imagery (Esri, Maxar, Earthstar Geographics and the GIS User Community). The old pictures: USGS, public domain.

## Error where the fit had not looked

In true metres, against the reference picture. The film is matched in windows of 640 m. One window in five was held back before anything was fitted or chosen; the others then took their turn at being left out. Every window counts the same. Each dot on the map above is one window, by its error when it was left out. The picture itself was made afterwards with all of them.

| Date | Frame | Windows (held back) | Held back: typical / RMSE | Every window in turn: typical / RMSE | 90% / 95% within | Worst point | Points left out as wrong | Windows too weak to use |
|---|---|---|---|---|---|---|---|---|
| 1966-01-21 | DZB00402400026H020001 | 41 (9) | 1.66 / 2.78 m | 1.65 / 2.68 m | 4.86 / 5.63 m | 8.99 m | 16 of 479 | 7 |
| 1976-08-28 | D3C1212-200449A004 | 75 (15) | 0.78 / 1.21 m | 0.79 / 1.2 m | 1.71 / 2.13 m | 5.84 m | 6 of 1755 | 10 |
| 1979-04-30 | D3C1215-200378A004 | 59 (12) | 0.84 / 1.65 m | 0.95 / 1.71 m | 2.49 / 4.16 m | 6.29 m | 32 of 1126 | 6 |
| 1984-07-11 | D3C1219-100075A008 | 78 (13) | 0.87 / 1.14 m | 0.91 / 1.6 m | 1.84 / 2.23 m | 12.38 m | 15 of 1400 | 6 |
| 1984-07-11 | D3C1219-100075A007 | 29 (6) | 1.06 / 2.25 m | 1.05 / 1.59 m | 2.32 / 2.69 m | 8.64 m | 5 of 446 | 6 |

### By what the film was compared with

Where old film shares too little with the reference picture it was matched with another finished date. That date's own error is then added to the figures above.

| Date | Frame | Compared with | Windows | Typical | 95% within |
|---|---|---|---|---|---|
| 1966-01-21 | DZB00402400026H020001 | esri-wayback-10 | 12 | 2.82 m | 6.6 m |
| 1966-01-21 | DZB00402400026H020001 | benghazi-1976-08 | 31 | 1.34 m | 3.88 m |
| 1966-01-21 | DZB00402400026H020001 | benghazi-1979-04 | 1 | 2.76 m | 4.1 m |
| 1976-08-28 | D3C1212-200449A004 | esri-wayback-10 | 41 | 0.98 m | 2.5 m |
| 1976-08-28 | D3C1212-200449A004 | benghazi-1979-04 | 34 | 0.64 m | 1.74 m |
| 1979-04-30 | D3C1215-200378A004 | esri-wayback-10 | 59 | 0.95 m | 4.16 m |
| 1984-07-11 | D3C1219-100075A008 | esri-wayback-10 | 62 | 0.92 m | 2.24 m |
| 1984-07-11 | D3C1219-100075A008 | benghazi-1979-04 | 18 | 0.83 m | 2.06 m |
| 1984-07-11 | D3C1219-100075A007 | esri-wayback-10 | 22 | 1 m | 2.44 m |
| 1984-07-11 | D3C1219-100075A007 | benghazi-1979-04 | 7 | 1.19 m | 4.71 m |

### Where the points lie

| | Urban | Suburban | Rural | Count |
|---|---|---|---|---|
| Land in the window | 67% | 29% | 4% | - |
| 1966-01-21: squares matched | 65% | 31% | 4% | 466 |
| 1976-08-28: squares matched | 69% | 29% | 2% | 1737 |
| 1979-04-30: squares matched | 85% | 15% | 0% | 1114 |
| 1984-07-11: squares matched | 73% | 26% | 1% | 1823 |

Urban: at least half of the 500 m around a spot is built up today; rural: less than a tenth (ESA WorldCover 2021, CC BY 4.0).

## The finished pictures, checked by other routes

Other windows than the fit's, and today's edition of the picture instead of the 2014 one. Nothing was left out for looking wrong.

| Date | Against today's picture: windows, typical / 95% | Against a date that passed: windows, typical / 95% (its own error added) | Corners shared with the other dates (typical) | Same corner read by eye beside today's picture, the film moved by a hidden amount (typical) | Tiles |
|---|---|---|---|---|---|
| 1966-01-21 | 3: 1.14 / 2.03 m | 1976-08, 49: 1.22 / 2.82 m | 1984-07: - m; 1979-04: - m; 1976-08: 1.48 m (1 windows) | - m (0 of 12 spots; 10 had nothing in common, 2 read but unsure); beside 1976-08: 1.82 m (30 of 48 spots; 14 had nothing in common, 4 read but unsure) | 761 files, 0 unreadable, 0 missing |
| 1976-08-28 | 33: 0.82 / 1.99 m | not needed | 1984-07: 1.32 m (28 windows); 1979-04: 1.09 m (54 windows); 1966-01: 1.48 m (1 windows) | 1.43 m (4 of 12 spots; 7 had nothing in common, 1 read but unsure) | 217 files, 0 unreadable, 0 missing |
| 1979-04-30 | 51: 0.83 / 1.74 m | not needed | 1984-07: 1.19 m (29 windows); 1976-08: 1.09 m (54 windows); 1966-01: - m | 1.46 m (7 of 12 spots; 4 had nothing in common, 1 read but unsure) | 217 files, 0 unreadable, 0 missing |
| 1984-07-11 | 48: 0.75 / 1.82 m | not needed | 1979-04: 1.19 m (29 windows); 1976-08: 1.32 m (28 windows); 1966-01: - m | 2.21 m (7 of 12 spots; 3 had nothing in common, 2 read but unsure) | 217 files, 0 unreadable, 0 missing |

### Points more than 8 m off

| Date | Compared with | Place (lon, lat) | Off | Matches there |
|---|---|---|---|---|
| 1976-08-28 | esri-wayback-12718 | 20.06903, 32.10060 | 8.5 m | 3 |
| 1984-07-11 | esri-wayback-12718 | 20.07344, 32.10807 | 9.2 m | 3 |
| 1984-07-11 | esri-wayback-12718 | 20.07284, 32.10898 | 8.6 m | 27 |

1984, two spots near 20.0731, 32.1085 (8.6 and 9.2 m): the roofs of tall blocks of flats, which lean to the west on this film; the streets beside them are in place. 1976, 20.0690, 32.1006 (8.5 m, three matches): a long straight wall with a hedge; the match slid along it, the wall itself is in place.

![The furthest of them](far-points.jpg)

## Resolution

![The same spot in every date](detail.jpg)

| Date | Camera | Archive's own figure | Film pixel on the ground | Delivered pixel | Sharpest map zoom |
|---|---|---|---|---|---|
| 1966-01-21 | KH-7 GAMBIT | 2 to 4 feet | 0.82 m | 0.51 m | 18 |
| 1976-08-28 | KH-9 HEXAGON | 2 to 4 feet | 0.82 m | 1.01 m | 17 |
| 1979-04-30 | KH-9 HEXAGON | 2 to 4 feet | 0.81 m | 1.01 m | 17 |
| 1984-07-11 | KH-9 HEXAGON | 2 to 4 feet | 0.92 m and 0.90 m | 1.01 m | 17 |

A film pixel is how finely the scan samples the ground; it is not the size of the smallest thing that can be recognised, which is two to three times larger. How it changes over each frame, shown within 500 m of a matched point (the film covers the rest of the window too):

![One film pixel on the ground, per frame](resolution.png)

## How sure this is

- The error is relative to the picture the site shows today, not to the true position on the ground. Four editions of it, compared with Sentinel-2, differ from it and from each other by up to about 4 m, so the position on the ground is known to about 2 to 5 m, no better.
- The film was matched with the edition `esri-wayback-10`, which shows things 0.17 m east and -0.23 m north of today's (measured in 45 windows, spread 0.36 m); this is taken out.
- Buildings lean away from the camera, so a roof can be off where the ground beside it is right. Here usually 1 to 5 m; in 1966, which was taken at a slant from the north-east, about 12 m to the south-west at the Berka barracks.
- Where a date has few windows (open water, ground that was rebuilt), the error there is less certain. The map above shows where they are.
- Nothing was filled in or drawn. Ground with no film has no tile.

## Where each picture comes from

| Date | Layer | USGS frame | Mission | Scan checksum (SHA-256) | Licence |
|---|---|---|---|---|---|
| 1966-01-21 | `benghazi-1966-01` | DZB00402400026H020001 | 4024 | `f36125d09b9f8831…` | Public domain (U.S. government work) |
| 1976-08-28 | `benghazi-1976-08` | D3C1212-200449A004 | 1212-2 | `765cafd99225c2ae…` | Public domain (U.S. government work) |
| 1979-04-30 | `benghazi-1979-04` | D3C1215-200378A004 | 1215-2 | `f770c7c3ed535983…` | Public domain (U.S. government work) |
| 1984-07-11 | `benghazi-1984-07` | D3C1219-100075A008, D3C1219-100075A007 | 1219-1 | `cef3bf6444b6be19…`, `424a6dc567edbe73…` | Public domain (U.S. government work) |
