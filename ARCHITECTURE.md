# Tripoli: Open Source — architecture (technical reference)

A record of Gaddafi's Tripoli, built from declassified files and the accounts of people who lived there. It maps prisons, security sites, military bases, the 1986 raid and the regime's killings, and backs them with 4,000+ documents (4,290 records on the map's side; 15,214 collected for research). Open read-only to anyone with the link; family members sign in to ask the AI about any place and to add their own notes.

## System

```mermaid
flowchart LR
  U[Browser / phone] -->|pages, data, tiles| A[Static site<br/>public/, served directly]
  U -->|/login /logout /api only| W[Cloudflare Worker<br/>worker/worker.js]
  W -->|family cookie| C[Claude API<br/>+ web search]
  W <--> K[(KV: reports,<br/>requests, spend)]
  W <--> S[(D1: visits, costs, review queue,<br/>corrections, sign-in failures)]
  A --> D[(public/data/*.js<br/>public/maps/ tiles)]
```

## Data model

```mermaid
erDiagram
  SITE ||--o{ RECORD : "tagged in (places)"
  AREA ||--o{ RECORD : "tagged in (places)"
  AREA ||--o{ SITE : "contains (distance)"
  SITE }o--o{ SITE : LINK
  REPORT }o--o| SITE : "note about (target)"
  REPORT }o--o| AREA : "note about (target)"
  ERA ||--o{ SITE : "filters (y0..y1)"
  OVERLAY }o--|| ERA : "dated (year)"
  SITE {
    string id
    string layer
    string level
    float lat
    float lon
    float r_km
    int y0
    int y1
  }
  AREA {
    string id
    string kind
    string summary
    string history
    string era
    string today
    list sources
  }
  RECORD {
    string i
    string y_type
    string d_date
    string s_source
    string r_rights
    list p_places
  }
  REPORT {
    string id
    string cat
    string title
    string text
    string how
    float lat
    float lon
    string target
  }
  OVERLAY {
    string id
    int year
    string tiles
    bbox bounds
  }
  OSM_FEATURE {
    int id
    string k_kind
    map t_tags
    geom g
  }
```

| Entity | File | Count |
|---|---|---|
| Site (curated event or place) | `public/data/sites.js` | 139 (+ 175 unplaced items) |
| Area (profile of a neighbourhood, building or camp) | `archive/areas/*` → `public/data/areas.js` | 172 (incl. 58 without coordinates) |
| Record (document or event) | `archive/*` → `public/data/records.js` | 4,290 |
| Connection (evidence-based link between two places) | `archive/research/links*.json` → `public/data/links.js` (`scripts/build-links.mjs`, `scripts/auto-links.py`) | 172 |
| Unknown entity (person, group or outside place linked in the files) | `archive/crest/extract*.jsonl` → `public/data/unknown.js` (`scripts/build-unknown.py`; free pictures via `scripts/unknown-photos.mjs`) | 259 entities, 247 links |
| Report (added by family) | Cloudflare KV `reports:v1` | live |
| OSM feature (today's map data) | `public/data/osm/*.json` | ~3,700 items in 14 files |
| Overlay (old map or satellite image) | `public/data/overlays.js` + `public/maps/` | 15 |

Evidence level is one of `documented`, `testimony`, `suspected` or `context`. Record rights is `public-domain` (full text shown), `cc-by-sa` (full text shown), or `link-only` (summary and link only).

## Pipeline

```mermaid
flowchart LR
  D["Documents<br/>FRUS · FBIS/JPRS · Wikipedia<br/>LoC · Amnesty/HRW/UN · Reagan/Bush"] -->|GitHub Actions| AR[(archive/)]
  AR -->|build-archive.mjs| R[records.js + docs]
  AR -->|build-areas.py| AA[areas.js]
  O["OpenStreetMap"] -->|fetch-osm.mjs| OJ[osm/*.json]
  M["Old maps<br/>AMS 1962 · Landsat"] -->|warp → WebP tiles| T[maps/*]
```

## Algorithms

**Asking about a place** (`contextFor` → Worker → Claude):

```mermaid
flowchart LR
  P[place] --> N["nearby: area, profiles ≤2.5 km,<br/>sites ≤4 km, family notes ≤1.5 km"]
  N --> R[matching archive records]
  R --> C[context ≤15k chars]
  C --> W["Claude + 3 web searches<br/>+ last 5 questions and answers"]
  W --> A[answer + 3 follow-ups + sources]
```

**Search ranking (Encyclopedia):** each query word scores +3 if it is in the title and +1 if it is in the body, plus +4 if the whole phrase is in the title. A year or year range filters results. Ties break by kind (place, then area, then event, then document) and then by date.

**Time filter:** a site is shown if it falls inside the selected era. If a year cursor is set, the site is shown if it starts on or before that year. It is bright while active (`y0 ≤ year ≤ y1`, or ±1 year for one-year events) and faded otherwise.

**Labels:** after each zoom or pan, labels are placed in priority order (sites, then districts), and any label whose box overlaps one already placed is hidden.

**Overlays:** paper map: IIIF scan → ground control points from the map's corner coordinates (ED50) → `gdalwarp` → WebP tiles, zoom 12–17. Satellite film: USGS scan → matched with a 2014 picture → fitted and checked → WebP tiles (`scripts/imagery`; guide in its `README.md`).

## All-Libya work

The plan to extend this to the whole country is the PRD named in `LIBYA-PROGRESS.md`, which is also the hand-over file (what is done, what was run to check it, what waits for the owner).

## Run

Deploy: see `SETUP-AI.md`. Cloudflare builds from `wrangler.jsonc`, and the Worker needs the secrets `ANTHROPIC_API_KEY`, `FAMILY_CODE` and `OWNER_CODE`.

Rebuild the data locally:

```sh
node scripts/build-archive.mjs   # rebuilds records.js
python3 scripts/build-areas.py   # rebuilds areas.js
node scripts/fetch-osm.mjs       # refreshes osm/*.json
```

Rights: U.S. government works are public domain. Wikipedia text is CC BY-SA. Everything else is shown as a summary with a link.


## The Unknown

A map style that swaps the city for a black plane: the people, organisations and places beyond Tripoli that the declassified files connect
(for example the Edwin Wilson and Frank Terpil arms network). Names and links come from the Claude Haiku extractions; spellings are merged in
`scripts/build-unknown.py`. Where Wikimedia Commons has a freely licensed photo or drawing of the same entity (checked against a Wikipedia
article that mentions Libya), it is shown with its credit; everything else gets a drawn stand-in, never a likeness.
Rebuild with `python3 scripts/build-unknown.py`; refresh pictures by running the "Find free pictures for The Unknown" workflow.

## Interface structure (December 2026 review)

Written from a read-only audit of commit 05f9b8f6. Line numbers are left out on purpose: search for the names.

### Who owns each piece of state
All state lives in the single app.js closure; workstation.js and unknown.js read it only through `ATLAS_API`.
| State | Owner (app.js) | Written by | Observers |
|---|---|---|---|
| selection | `var selected` | `markSelected`, via `closePanel('sheet')`, `openSite`, `API.sheet` | `API.onSelect` (workstation `syncStatus`), `shareSync`, `syncRings`, `applyFocus`, timeline `.sel` |
| region | `curRegion`, `inView`, `opened` | `API.setRegion`, `openRegion`, `refresh()` recomputes `inView` from the map | `visible()`, `syncPlaces`, legend, workstation crumbs/`syncCountry` |
| layer filters | `active{}` + `inputs{}` | checkboxes, `setInput`, `shareApply` (`off=`) | `visible()`, `refresh`, `drawLegend` |
| period | year sliders / chips (3515, 722) via `inPeriod` | Layers panel | `visible()` |
| timeline year | `timeYear`, `timeRange` | `setYear`, timeline drag, `shareApply` (`t=`) | `refresh`, `shareState` |
| table filters, sort, checked rows | workstation.js `filt`, `sort`, `picked` | table inputs | `drawTable`, `syncStatus`, export |
| language | `localStorage atlas.lang` → `ATLAS_LANG` (i18n.js:7–10) | `ATLAS_SET_LANG` (reloads the page) | i18n walker, app.js 1634/2230 |
| theme, text size | `localStorage atlas.theme` (boot.js), `store` | `setTheme` | CSS |
| address | derived: `shareState()`; written with `history.replaceState` 400ms after changes; read once 600ms after load | — | — |

`markSelected()` assigns `selected` before it calls `API.onSelect`, so observers read the new value. `API.onSelect` and
`API.onRefresh` are single slots: a second subscriber would replace the first.

### Script order, lazy loads and override rule
public/index.html order (classic scripts, no defer/module):
- head: `moved.js` (old-address redirect) → `boot.js` (theme before paint) → leaflet.css, fonts.css → inline style → foundry.css → workstation.css → intel.css.
- body end: `vendor/leaflet/leaflet.js` → `data/config.js` → `data/sites.js` (creates ATLAS_LAYERS, LEVELS, SITES, LINKS, UNPLACED, DISTRICTS) → region files that each do `ATLAS_SITES = ATLAS_SITES.concat([...])`: benghazi, tripolitania, sirte, fezzan, benghazi-more, tripolitania-more, cyrenaica-more, sirte-more, fezzan-more, approved-1969-2010, approved-benghazi, approved-tripoli → overrides, which must stay last and in this order: `zz-additions.js` (adds approved sentences/sources to existing entries), `zz-icons.js` (sets `icon`, creates ATLAS_ICON_CLASSES), `zz-positions.js` (moves matched entries, creates ATLAS_OFFMAP) → questions, areas, unplaced, links, memorial, overlays, stories, elder-questions, people, panels, grades, regions, speeches → `i18n.js` (needs the data for names; adds the language button) → `when-years.js` → `name-fold.js` → `data/names.js` → `layer-icons.js` → `spread.js` → `admin.js` → `app.js` (creates ATLAS_API at its end) → `unknown-draw.js` → `unknown.js` → `workstation.js` (needs ATLAS_API; sets `onSelect`/`onRefresh`).
Lazy loads: `data/quotes.js` (first record with sources), `data/records.js` (archive section, Encyclopedia, timeline), `data/sources.js`, `data/connection-notes.js`, `data/unknown.js` → `data/unknown-pics.js` → `data/unknown-links.js` → `unknown-merge.js` (Intelligence), `vendor/maplibre/*` (3D), `data/osm/<key>.json`, `data/buildings/index.json` + tiles, `data/docs/<id>` (reader), `sw.js` (only on Save offline).
Tests to run after any extraction: cold start, `#p=` deep link, blocked `records.js`, offline start from a saved copy — none of these exists as an automated check today (see 93).

### Style sheets
Four layers, later wins: (1) inline `<style>` in index.html lines 30–460 (original dark design, `:root` vars `--ink/--bg/--panel/--ring`); (2) foundry.css (`--fy-*`, `html.dark`, Arabic rules 699–763); (3) workstation.css (tokens on `html[data-theme]`, sections 1–10 listed in its header, high specificity `html[data-theme] …`, several `!important`); (4) intel.css. Two theme switches coexist (`html.dark` and `html[data-theme]`), both set by boot.js. Because layers 1–2 are still partly live (e.g. `html.ar .d-ar`), do not delete or reorder; any move must stay inside one file and keep rule order. Safe small step: add new RTL/bidi rules at the end of workstation.css section 10.

### Checks for an interface change

| Check | What it proves |
|---|---|
| `node scripts/test-integrity.mjs [ref]` | every research file is byte-for-byte the reference commit's; data globals, records and order are equal |
| `node scripts/test-ui.mjs` | in a real browser: each eligible entry has a marker, selection status, record fields, search tabs and paging, old links, regions, Arabic order, phone panels (skips if Playwright is absent) |
| `node scripts/preflight.mjs` | everything else, before any push to main |

`test-text.mjs`, `test-redirect.mjs` and `test-positions.mjs` read `app.js` as text, so moving code between files needs those tests updated in the same change.
The task index for `scripts/` and the workflows is `scripts/README.md`.
