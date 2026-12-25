# scripts/: what each one is for

From a read-only audit in December 2026. Paths and working directories are unchanged: run everything from the repository root.
None of the workflows should be run to test an interface change: all of them commit and push, and a push to `main` deploys.

## Scripts by task
- Tests (safe, local, no network): test-health, test-lebanon, test-positions, test-redirect, test-runlog, test-search, test-sw, test-text, test-timeline, test-unknown-links, test-unknown-pics, test-worker.
- Validation: check-evidence, check-model, check-panels, check-secrets, preflight (runs the tests plus `build-pages --check`, `build-claims --check`), sample-check, safety-check, review-positions, ocr-score.
- Build (rewrite files under public/data or archive — do not run for UI work): build-archive, build-areas.py, build-claims, build-gazetteer, build-landsat.py, build-links, build-model-file, build-names, build-overlays-index, build-overlays.sh, build-pages, build-quotes.py, build-regions, build-review, build-sources-index, build-speeches, build-unknown.py, split-landmarks, self-host-fonts.
- Apply/approve (rewrite generated data): apply-icons (→ zz-icons.js), apply-osm-positions (→ zz-positions.js), apply-unknown-links, apply-unknown-pics, approve-positions, write-regional, review-export, locate-regional.
- Ingestion (network): collect-cables, collect-cited, collect-countrystudy, collect-fbis, collect-gov, collect-maps, collect-wikipedia, fetch-buildings, fetch-osm, ia-crest-fetch, ia-crest-fts, ia-crest-list, import-frus.py, wayback, discover-maps, osm-places, osm-streets, usgs-declass.py, usgs-download.py, usgs-match.py, usgs-register.py, unknown-photos, unknown-photos-more, find-coords.py.
- Research with paid AI calls: crest-extract, read-positions, explain-connections; no-AI research: auto-links.py, propose-links, make-other-docs.
- Probes (network, one-off): probe.mjs, probe2, probe-archives, probe-crest, probe-fbis, probe-weapons-sites.py/2, mirror-probe, crest-demo, crest-test, probe-urls.txt.
- Maintenance: backup-sources.sh, weekly-report, coverage-cutline.py, matches-to-gcps.py, prune-hi-tiles.py.
- Demo video: record-demo.ts, render-bookends.ts, render-vertical.ts, score-demo.ts.
- Shared: lib/ (fetcher, places, provenance, regions, demo-captions), resolve.py, place_aliases.py, data/, fixtures/region-fixture.js.
Do not move or rename: workflows call these by path and several workflows start on a push that touches them.

## Workflows (.github/workflows)
All declare `permissions: contents: write` and commit + push their output to the repository. There is no test workflow and no deploy workflow (deployment is Cloudflare's on push to main, `wrangler.jsonc`: assets `./public`, Worker `worker/worker.js`, KV `ATLAS_KV`, D1 `STATS`).
| File | Trigger | Runs | Writes | Secrets |
|---|---|---|---|---|
| buildings | manual; monthly cron; push to main touching the script/workflow | fetch-buildings | public/data/buildings | – |
| collect | manual; push main touching `archive/wikipedia/sources.txt`, `scripts/collect-*.mjs` | collect-wikipedia, -countrystudy, -maps | archive/maps, sources.txt, archive/runs | – |
| collect-fbis / collect-gov | manual; push main touching own script | collect-fbis / collect-gov | archive/fbis / archive/gov | – |
| crest-extract | manual, inputs mode/n/set/only | crest-extract or read-positions | archive/crest, archive/review | ANTHROPIC_API_KEY (paid) |
| crest-pull | manual | ia-crest-fts, ia-crest-fetch | archive/crest | – |
| explain-connections | manual, inputs mode/n | explain-connections | archive/research, public/data/connection-notes.js | ANTHROPIC_API_KEY (paid) |
| fetch-photo | manual; push main touching the workflow | inline | public/img | – |
| find-coords | manual; push main touching script | find-coords.py | archive/research/coords-candidates.json | – |
| ia-crest-fetch / ia-crest-list | manual | same-named scripts | archive/crest | – |
| maps | manual; push main touching overlays.json or map scripts | discover-maps, build-landsat, build-overlays-index | public/maps, archive/maps, public/data/overlays.js | – |
| osm-data | manual; monthly cron; push main touching fetch-osm | fetch-osm | public/data/osm | – |
| unknown-photos | manual | unknown-photos | archive/unknown | – |
| usgs | manual; daily cron; push main touching script | usgs-declass.py | archive/maps/usgs-*.json | USGS_TOKEN, USGS_USERNAME |
| usgs-download | manual, input `only` | usgs-download, usgs-register, prune-hi-tiles, build-overlays-index | map tiles, overlays.js | USGS_* |
| usgs-match | push (ANY branch) touching `archive/maps/match-queue.json` or the workflow | usgs-match.py | archive/maps/matches | – |
| vendor | manual; push main touching the workflow | inline | public/vendor/maplibre | – |
Risk for this project: a commit that edits `scripts/collect-*.mjs`, `fetch-osm.mjs`, `fetch-buildings.mjs`, `find-coords.py`, map scripts or any workflow file starts a network job once it reaches main; `usgs-match` has no branch filter. UI work should not touch those paths.
