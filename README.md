# TRIPOLI: OPEN SOURCE

**A sourced map of Libya under Gaddafi, 1969–2011.** Each pin says what happened, when, and which documents it cites. Most claims do not have a confirmed passage from their source yet: see [What has been checked so far](#what-has-been-checked-so-far). It was built for one family looking for the truth about their country, and it is open to anyone.

![how it works](docs/how-it-works.svg)

## In one minute (no computer science needed)

Imagine a huge pile of old paper: American intelligence files, translated Libyan radio, human-rights reports, survivors' interviews. Nobody can read it all.

This project does four plain things with that pile:

1. **Reads it** with a small AI that fills in a form: *where, when, what, and the exact sentence that supports it.*
2. **Checks the AI** with ordinary code. A passage counts as confirmed only if it is found word for word in the stored document. Most entries on the map do not have a confirmed passage on record yet.
3. **Admits doubt.** Every pin carries an evidence level and a grade. If only the town is known, the pin sits on the town with a wide circle, not a falsely precise dot.
4. **Puts it on a map**, laid over declassified spy-satellite film from 1966, 1972, 1976 and 1983, so you can see the same ground then and now.

## The Tripoli Ontology

An **ontology** is just the agreed list of *things* the system knows about and how they connect. This project calls its own list **the Tripoli Ontology**. It has three kinds of thing:

| Object | Plain meaning | Real example |
|---|---|---|
| **Source** | One document or web page, recorded with its address and, where its text was read, a fingerprint | `src-edde81b75ce4`: Arabic Wikipedia, "Liberation of Tripoli (2011)", fetched 2026-10-17 |
| **Claim** | "This source is cited for this about that subject". It carries the exact passage once that passage has been confirmed | `c-2f63c030f1a7`: rebels freed 500 detainees from Jdeida prison (the stored passage is in Arabic) |
| **Subject** | A place, event or connection on the map | `site:jdeida`: Jdeida prison, detention, 1979–2011, ±3.5 km |

The **claim** is the link between a source and a subject: Source → Claim → Subject. Today the Ontology holds 745 sources, 1,389 claims and 824 subjects (`archive/model/`). Of the subjects, 792 have at least one claim. The other 32, mostly city districts, have none yet.

## One fact, followed all the way

![ontology flow](docs/ontology-flow.svg)

This example has a confirmed passage. Most claims do not have one yet.

1. **Source.** The document is recorded with its address and a fingerprint. This one also has a stored copy and an archived copy. That is not true of every source: 422 of the 745 have a stored copy and 522 have an archived copy.
2. **Claim.** The exact passage is copied out beside it. Code (`check-model.mjs`) then looks for that passage in the stored text, ignoring only spacing, capital letters and character formatting. If it is not there, the passage is rejected.
3. **Subject.** The claims about one place are gathered into one subject, with its layer, evidence level, years and position.
4. **Pin.** The subject is drawn on the map. Clicking it shows its text and every source behind it.

## What has been checked so far

As of 22 December 2026:

| State of the claim | Claims |
|---|---|
| **Passage confirmed.** The passage is stored, and code found it word for word in the source text | 110 |
| **Not confirmed yet.** No confirmed passage is on record for the claim | 1,279 |
| **Total** | 1,389 |

The check has also started on single statements inside these claims. So far 153 statements are recorded as contradicted by the source they cite (32) or not backed by it (121). They are listed in `data/verified_passages.json`. The map still shows the old wording for these until each one is corrected.

The unconfirmed claims are being read against their sources. Some will turn out to be only partly supported, or wrong, and their wording will be corrected. Some cannot be checked until a copy of their source is recovered, because the original page is gone or cannot be opened.

The evidence levels and grades on the map describe the sources. They do not mean that a passage has been confirmed.

## The final product

Here is the same fact on the live map: Jdeida prison, with its circle of doubt, the evidence level, the sources in the panel, and the timeline below.

![map snapshot](docs/map-snapshot.png)

## What you can do with it

| You want to… | Use… |
|---|---|
| See what happened where | A pin. Layers: detention, security, military, airstrikes, battles, killings and repression, power, landmarks |
| See the city as it was | The old-film layers (1966 · 1972 · 1976 · 1983) against today's imagery |
| Follow events in order | The timeline: drag the year and pins appear and fade |
| Know how sure we are | The grade beside each source (A–F) and each entry (1–6) |
| See who is linked to whom | The link view of people, places and organisations |
| Search | English or Arabic |

## Reading one pin

![one pin](docs/one-pin.svg)

Where sources disagree, the pin says so and keeps both versions.

## Why you can trust it (and where you cannot)

![trust](docs/trust.svg)

- **Passages are checked against stored text**, not against a model's memory. Where no text is stored, the passage stays unconfirmed.
- **Locations** come only from coordinates printed in a document or from a published reference. A model never supplies a coordinate.
- **Private people** named only in diplomatic cables are not published by name.
- **Limits, stated plainly.** A confirmed passage shows that the words are in the source, not that the source is right. An unconfirmed claim has not reached even that point. Most sources are American or translated Libyan state media. Where one publisher alone reports a killing, the pin says "reported, not confirmed".

## What is in this repository

| Folder | Plain meaning |
|---|---|
| `public/` | The website itself: map, pins, panels, icons |
| `scripts/` | The checking and building tools. `node scripts/preflight.mjs` runs every check before anything is published |
| `worker/` | The small server that keeps the family sign-in and AI guide private |
| `.claude/agents/` | Seven narrow AI helpers that propose reviews. None can publish |
| `ARCHITECTURE.md` | The technical reference, for engineers |

## Keys and secrets

None are in this repository. The AI guide needs three secrets (`ANTHROPIC_API_KEY`, `FAMILY_CODE`, `OWNER_CODE`) that live only in the hosting dashboard. See `SETUP-AI.md`. `node scripts/check-secrets.mjs` scans every tracked file and runs in preflight.

## Sources and rights

U.S. government works are public domain. Wikipedia text is CC BY-SA. Everything else is shown as a short summary with a link to the original.
