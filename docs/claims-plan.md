# Plan: claim passages (Track A) and Benghazi (Track B)

Counts were checked against `archive/model/` and `archive/review/` on 22 December 2026.

## Rules
- A passage is an exact slice of the staged source text, saved with its position. The check ignores spacing and line breaks only.
- The owner approves every item. Nothing reaches `main` without the owner's "Push".
- **Canonical file:** approved passages and atomic statements live in `data/verified_passages.json`. `build-claims.mjs` reads and merges it. Never edit `archive/model/claims.json`: it is generated.
- **Additive facts:** the 1,389 original claims stay. Atomic facts are added with `field: "fact"` and `parent_claim_id`.
- **Checksum changes are a flag:** keep the new text in staging, record the new checksum, set `checksum_changed: true`.
- **Audit traps** (`is_audit_trap: true`) exist only in the review page's memory. They are never saved or exported. The page shows the score at the end.
- Outcomes: supported, partly supported, not supported, contradicted, source unavailable, not applicable. A bare mention is not support. Where sources disagree, both stay.
- **One place for source texts** (owner's decision, 22 December 2026): the `archive/` folder on the `libya-cables` branch, where the earlier texts already are. Newly fetched texts go to `archive/cited-cache/`, listed in `archive/index.json`. `data/staging_sources` is only a link to that folder. The texts do not go to `main` or the work branches. The branch is public; the owner will deal with copyright later.
- Working files stay in git-ignored `data/work/`. Pause at 500 MB downloaded. Never commit passwords, keys or private names.

## Track A: 1,194 claims (1,279 without a passage, less the 85 Benghazi claims Track B owns)
| Tier | Claims |
|---|---|
| 1 Prisons and killings | 137 (142 on 40 subjects, less 5 Benghazi claims on 2 subjects) |
| 2 Security, airstrikes, battles, seats of power | 100 |
| 3 Connections and timeline items not already in tier 1 | 251 |
| 4 Everything else | 706 |

Link-only sources (90): 54 OpenStreetMap (63 claims, not applicable), 32 refused an earlier fetch, 3 had no readable text, 1 never tried (Wikipedia, Sabha Airbase: fetch it).
The 35 refused or unreadable sources are not fetched again from their own sites. 20 of them have a Wayback Machine copy already on record; whether to read those copies is the owner's decision. Until then: source unavailable.

## Track B: Benghazi, 1911 to present
1. The 85 existing Benghazi claims, none with a passage. All 85 sources were stored on the owner's computer.
2. The review queue holds 132 Benghazi candidates, but 75 are already on the map (73 generated pins, 2 written by hand). The other 57:
   - 22 are new since the last import, and 2 have no recorded status (check for duplicates first)
   - 13 were left out because they also name Tripoli
   - 8 are before 1969 and 8 after 2011: now in scope for Benghazi
   - 4 carry a safety flag because they name a victim: owner decides each one
3. Only then, Internet Archive discovery, after the owner approves the queries.

The timeline already runs 1905 to 2026.

## Internet Archive search plan (Track B, not run; needs the owner's approval)
Search API: `https://archive.org/advancedsearch.php`, one request at a time, 1.5 s apart, through `lib/fetcher.mjs`. Metadata first; text only for items kept.
Every query adds `AND mediatype:texts`. Items already cited (113 archive.org sources) or in the stored collections are removed before anyone reads them.

| Batch | Query |
|---|---|
| 1911-1942 | `(Benghazi OR Bengasi OR Berenice) AND (Cirenaica OR Cyrenaica) AND date:[1911-01-01 TO 1942-12-31]` |
| 1943-1951 | `(Benghazi OR Bengasi) AND (Cyrenaica OR Senussi OR Sanusi) AND date:[1943-01-01 TO 1951-12-31]` |
| 1952-1968 | `Benghazi AND (Libya OR Idris OR consulate OR university) AND date:[1952-01-01 TO 1968-12-31]` |
| 1969-1979 | `(Benghazi OR Banghazi OR "Ben Ghazi") AND (Qadhafi OR Qadhdhafi OR Gaddafi OR students) AND date:[1969-01-01 TO 1979-12-31]` |
| 1980-1989 | the same names `AND (JPRS OR FBIS OR raid OR executions) AND date:[1980-01-01 TO 1989-12-31]` |
| 1990-2010 | the same names `AND (Islamist OR HIV OR hospital OR protest) AND date:[1990-01-01 TO 2010-12-31]` |
| 2011-present | `Benghazi AND (uprising OR consulate OR Haftar OR "Operation Dignity") AND date:[2011-01-01 TO 2026-12-31]` |
| Arabic, all years | `(بنغازي OR بنغازى) AND (ليبيا OR برقة)` |

Eight triage workers, one per batch, read only the metadata and snippets the downloader has saved. Two or three analysis workers read the kept texts and draft proposals. Every proposal goes through the same exact-text check as Track A.

## Pilot results (22 December 2026)
25 claims became 51 facts: 37 supported, 9 partly supported, 1 not supported, 2 source unavailable, 2 not applicable. All 46 passages match their source exactly.
- `archive.org/details` and CIA reading room addresses return a catalogue page. The scan text must be fetched separately (`text_file` in the staging index).
- Two-column PDFs mix their columns in the text copy and need reading by column.
- Of the 85 Benghazi claims, 19 belong to 16 entries now shown in Intelligence mode only.
