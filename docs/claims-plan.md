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
- Source texts, bundles and working files stay in git-ignored `data/staging_sources/` and `data/work/`. Pause at 500 MB downloaded.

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
