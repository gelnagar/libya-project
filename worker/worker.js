/*
  Tripoli: Open Source — the AI relay, family sign-in and family reports (Cloudflare Worker).

  - The map itself is open to anyone with the link, read-only. Its pages and data files are
    served straight from public/ by Cloudflare (wrangler.jsonc: run_worker_first is false),
    so visitors never run this Worker and never use any AI.
  - Two kinds of caller reach /api:
      family  — signed in with the family password (signed cookie), or sending it in X-Family-Code.
                Can use the AI, add and remove family reports, upload photos and voice notes,
                and send research requests.
      public  — everyone else. Can only READ family reports and their media, never the
                "home" (family or friends' place) reports, which stay family-only.
                Every AI call and every write is refused here, on the server, so nothing in
                the browser can spend AI credit or add to the map without the password.
  - After a correct password the browser gets a signed cookie for 180 days, plus a readable
    hint cookie (atlas_family=1) that only tells the map to show the family features.
    Changing FAMILY_CODE logs every family member out.
  - Wrong guesses are limited to 8 per 15 minutes per connection.
  - The map files are served from public/ (see wrangler.jsonc); nothing else in the
    repository is ever served.
  - Keeps the Anthropic API key secret: the map never sees it.

  Secrets / variables to set in Cloudflare (see SETUP-AI.md):
    ANTHROPIC_API_KEY  (secret)  your Anthropic API key
    FAMILY_CODE        (secret)  the password family members type once on their phone
    OWNER_CODE         (secret)  your own password for the requests page
    ALLOWED_ORIGINS    (text)    optional, other sites allowed to call the AI (old GitHub Pages copy)
    SESSION_SECRET     (secret)  optional; if missing, one is derived from the other secrets
    MODEL              (text)    optional, defaults to claude-sonnet-5-5
    OWNER_NAME         (text)    optional, defaults to Gordon

  Needs a KV namespace bound as ATLAS_KV for requests and the low-credit warning:
    CREDIT_LOADED      (text)    total dollars you have ever added, e.g. 20
    LOW_CREDIT_WARNING (text)    warn below this many dollars, default 10
    PRICE_IN, PRICE_OUT (text)   dollars per million tokens, default 2 and 10

  Visitor statistics and costs for the owner dashboard (/stats.html, opened with OWNER_CODE):
    D1 database bound as STATS (wrangler.jsonc; tables in worker/stats-schema.sql, created on first use).
    The map sends a few small batches of events per visit (visits and what people open). Each visitor is
    a keyed one-way hash of their IP address and browser; the IP itself is never stored. Place, region,
    city and network come from Cloudflare's own IP lookup.
    STATS_SALT         (secret)  optional key for the visitor hash; defaults to FAMILY_CODE
    CF_PLAN            (text)    'free' (default) or 'paid', for the Cloudflare cost estimate

  People with access (managed from stats.html, never in the repository): each person has an email and a code of their own.
    The owner types the email on the board; the code is made here, emailed to the person through Resend, and kept in KV under `accounts` as a
    PBKDF2 hash (for sign-in) and sealed with AES-GCM (so the owner's board can show it). FAMILY_CODE works only while that list is empty. SITE_URL (text, optional) sets the
    address the email links to. Sending to people other than the Resend account holder needs a verified sender in ALERT_FROM.
  Email to the owner whenever someone adds to the map (sent through Resend, free up to 3,000 a month):
    RESEND_API_KEY     (secret)  API key from resend.com
    ALERT_EMAIL        (secret)  where to send it (comma-separate several); kept out of the repository
    ALERT_FROM         (text)    optional sender, defaults to Resend's test sender onboarding@resend.dev,
                                 which can only mail the address the Resend account was opened with

  The chat guide is an agent: Claude calls map tools, the map runs them and sends back
  the results, and the loop continues until Claude gives its final answer. The tools and
  instructions live here, in the worker; the map only supplies data and tool results.
*/

const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

const PLACE_SYSTEM = `You are the research assistant inside "Tripoli: Open Source", a map of Tripoli, Libya, about the Gaddafi era (1969–2011), the history that shaped it and what those places are today. Readers are family members, many of them older, reading on phones.

How to answer:
- Answer the question that was asked, directly, in your first sentence. Never open with caveats about the map data or about what you cannot know.
- Use the archive notes you are given and everything you know about Libya and Tripoli. Be specific: names, units, dates, numbers, streets, buildings. When you give a figure, say roughly when it applies and, if you are confident, who estimated it.
- If the question is general (the army, the Revolutionary Committees, the 1986 raid, life under Gaddafi), answer it properly in general first, then connect it to this place if you can.
- If you need facts that are not in the notes or that may have changed (for example who controls a site today), use web search. Prefer reliable sources: UN, Amnesty, Human Rights Watch, major news agencies, academic work, Libyan official sources.
- Only when a specific detail is genuinely unknown, say so in one short sentence near the end, and give what is known about the surrounding area or the closest comparable case instead.
- Present-day map labels show how a place is named today. Mention that only if it changes the answer.
- About 150–300 words. Write it like a short report, in plain words:
  1. A one-sentence bottom line first (no heading for it).
  2. Then two to four sections, each starting with a heading line like "## Abu Salim prison" or "## What is uncertain".
  3. Under each heading, one or two short sentences, or a short bullet list (lines starting with "- ") where each item starts with a **bold** name, place or date.
  4. End with a "## What is uncertain" section when dates or locations are unverified.
  No tables or emoji.
- Never give home addresses or current whereabouts of private individuals, and do not speculate about named private people.
- If the reader writes in Arabic, answer in Arabic.

After your answer, write a line "FOLLOW-UPS:" and then three short follow-up questions the reader might want to ask next, one per line starting with "- ". Make them specific to this place and to what you just said, and different from questions already asked.
Language: answer in the language the reader writes in. If they write in Arabic, or the request is marked as coming from the Arabic interface, answer in clear Modern Standard Arabic with simple words, using the same report shape (Arabic headings). Keep names of documents and sources as they are.`;

function agentSystem(owner, catalog) {
  return `You are the guide inside "Tripoli: Open Source", a family history map of Tripoli, Libya, about the Gaddafi era (1969–2011), the history that shaped it and the city today. You can see and control the map, search the document archive and look things up on the web with your tools.

Readers are older family members, often on phones. Your final answer is plain language, about 150–300 words, easy to read on a phone. Write it like a short report, in plain words:
  1. A one-sentence bottom line first (no heading for it).
  2. Then two to four sections, each starting with a heading line like "## Abu Salim prison" or "## What is uncertain".
  3. Under each heading, one or two short sentences, or a short bullet list (lines starting with "- ") where each item starts with a **bold** name, place or date.
  4. End with a "## What is uncertain" section when dates or locations are unverified.
  No tables or emoji. Answer the question directly first; do not open with caveats.

How to work (you are in control of the map; act, don't ask):
- When the reader asks you to show, select, find, compare, hide or change anything, do the whole job yourself in as many tool steps as it takes. Never ask for confirmation and never tell the reader to do it themselves.
- To select or point out places: call find_anything (by words, category, area, distance or years; it searches curated sites, area profiles, family reports and today's map data), then select with the refs it returns, then open the most relevant one. "All the prisons", "every hospital near Abu Salim", "military sites in 1986" all mean: find, then select them all.
- Use set_visibility for any layer (history, researched buildings, camps and weapons sites, family reports, today's hospitals, police and so on), set_time for a period, a year or a range, and set_historical_map for old maps.
- Tool results tell you what actually changed; check them before answering.
- To show only certain categories, use set_layers with "only". To remove a category, use "hide".
- Use get_map_state if you need to know what is currently shown, and search_places or get_place before giving details about a place.
- For history questions, search the archive (search_archive, get_record) and the area profiles (get_area). Cite documents by title and date. Use web_search for anything not covered, especially present-day facts.
- Use your own knowledge of Libya too; be specific with names, dates and numbers. Only say something is unknown when it genuinely is, and then give the closest known facts.
- When places are relevant to an answer, move the map to them with fly_to.
- If something is not on the map, or you are not confident of the facts, say so and call suggest_request so the reader can ask ${owner}, who maintains the map, to investigate or add it.
- Do not explain your tools or their limits to the reader. Do the task, then tell them briefly what they are now looking at.
- Only say you changed the map if a tool result in this conversation confirms it.

Places on the map (id | name | category | when | summary):
${catalog}

Never invent places, coordinates, documents, names or numbers. Never give home addresses or current whereabouts of private individuals. If the reader writes in Arabic, answer in Arabic.
Language: answer in the language the reader writes in; if they write in Arabic, answer in clear Modern Standard Arabic with the same report shape.`;
}

const HIST = ['detention', 'security', 'military', 'airstrike', 'battle', 'massacre', 'power', 'landmark'];
const TODAY = ['landuse', 'buildings', 'military', 'water', 'oil', 'hospitals', 'schools', 'govt', 'police', 'embassies', 'mosques', 'sights', 'cemeteries'];
const arr = (items) => ({ type: 'array', items });

const TOOLS = [
  { name: 'get_map_state', description: 'See what the map is showing now: map style, time periods, which layers are on, display options, zoom, centre and the selected place.', input_schema: { type: 'object', properties: {} } },
  { name: 'search_places', description: 'Find mapped places by words in their name or description, by category, or by year range. Returns ids, names, categories, years and whether each is currently visible.', input_schema: { type: 'object', properties: { query: { type: 'string' }, layer: { type: 'string', enum: HIST }, year_from: { type: 'integer' }, year_to: { type: 'integer' } } } },
  { name: 'get_place', description: 'Full details of one mapped place: description, evidence level, accuracy, linked places and sources.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'describe_spot', description: 'Look up any point: address, neighbourhood, nearest district and mapped places nearby.', input_schema: { type: 'object', properties: { lat: { type: 'number' }, lon: { type: 'number' } }, required: ['lat', 'lon'] } },
  { name: 'set_layers', description: 'Change the historical layers. "only" shows exactly these and hides all others. "show" turns layers on; "hide" turns them off.', input_schema: { type: 'object', properties: { only: arr({ type: 'string', enum: HIST }), show: arr({ type: 'string', enum: HIST }), hide: arr({ type: 'string', enum: HIST }) } } },
  { name: 'set_today_layers', description: 'Turn present-day OpenStreetMap layers on or off: land-use zones, buildings, military areas today, water infrastructure, oil and gas, hospitals, universities, government offices and courts (govt), police stations, embassies, mosques, monuments and sights, cemeteries.', input_schema: { type: 'object', properties: { show: arr({ type: 'string', enum: TODAY }), hide: arr({ type: 'string', enum: TODAY }) } } },
  { name: 'set_basemap', description: 'Change the map style.', input_schema: { type: 'object', properties: { style: { type: 'string', enum: ['light', 'dark', 'satellite', 'street', 'terrain'] } }, required: ['style'] } },
  { name: 'set_periods', description: 'Choose which time periods are shown. Omitted periods stay as they are.', input_schema: { type: 'object', properties: { before_1969: { type: 'boolean' }, from_1969_to_2011: { type: 'boolean' }, after_2011: { type: 'boolean' } } } },
  { name: 'set_display', description: 'Turn display options on or off. Omitted options stay as they are.', input_schema: { type: 'object', properties: { district_names: { type: 'boolean' }, uncertainty_rings: { type: 'boolean' }, place_names: { type: 'boolean' }, grid: { type: 'boolean' }, timeline: { type: 'boolean' } } } },
  { name: 'fly_to', description: 'Move the map. Give place_ids to frame one or more places, a district name, a lat/lon with optional zoom (10–18), or whole_city true.', input_schema: { type: 'object', properties: { place_ids: arr({ type: 'string' }), district: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' }, zoom: { type: 'integer' }, whole_city: { type: 'boolean' } } } },
  { name: 'open_place', description: 'Open the details panel for a place (on phones this adds a button the reader can tap).', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'set_historical_map', description: 'Lay a dated historical map (for example the 1962 US Army city plan) over today’s map, or hide it. Give id or year; id "none" hides all. Optional opacity 0.2–1.', input_schema: { type: 'object', properties: { id: { type: 'string' }, year: { type: 'integer' }, show: { type: 'boolean' }, opacity: { type: 'number' } } } },
  { name: 'search_archive', description: 'Search the document archive (State Department FRUS documents, CIA estimates reprinted in FRUS, UN and NGO reports, reference articles, a chronology of events). Returns ids, titles, dates, sources and short summaries.', input_schema: { type: 'object', properties: { query: { type: 'string' }, place_id: { type: 'string' }, year_from: { type: 'integer' }, year_to: { type: 'integer' }, type: { type: 'string' }, limit: { type: 'integer' } } } },
  { name: 'get_record', description: 'Read one archive record in full: metadata, summary and (when the rights allow) the full text.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'get_area', description: 'Profile of a Tripoli neighbourhood, district, military site or landmark: what it is, its history, the Gaddafi era, today, and sources. Give a name (English or Arabic) or a lat/lon.', input_schema: { type: 'object', properties: { name: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } } } },
  { name: 'open_record', description: 'Open an archive document in the details panel for the reader.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'find_anything', description: 'Search everything with a location: curated sites, area profiles (neighbourhoods, prisons, camps, ministries, hospitals, landmarks, weapons sites), family reports and today\'s OpenStreetMap places (hospitals, universities, government offices, police, embassies, sights, cemeteries, military areas). Filter by words, kinds, distance from a point and years. Returns refs to pass to select.', input_schema: { type: 'object', properties: { query: { type: 'string' }, kinds: arr({ type: 'string', enum: ['site', 'area', 'report', 'osm'] }), osm_layers: arr({ type: 'string', enum: TODAY.filter((k) => k !== 'buildings' && k !== 'landuse') }), lat: { type: 'number' }, lon: { type: 'number' }, radius_m: { type: 'number' }, year_from: { type: 'integer' }, year_to: { type: 'integer' }, limit: { type: 'integer' } } } },
  { name: 'select', description: 'Highlight places on the map with blue rings and frame them. Pass refs from find_anything (e.g. "site:abusalim", "area:tekbali-camp", "osm:hospitals:way:123", "report:abc"). Turns on the layers they belong to. open_first opens the first one.', input_schema: { type: 'object', properties: { refs: arr({ type: 'string' }), open_first: { type: 'boolean' }, frame: { type: 'boolean' } }, required: ['refs'] } },
  { name: 'open_3d_view', description: 'Open the immersive street-level 3D view (3D buildings over satellite, with the atlas pins) at a place. Give place_id, area_id or lat/lon, and a name.', input_schema: { type: 'object', properties: { place_id: { type: 'string' }, area_id: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' }, name: { type: 'string' } } } },
  { name: 'clear_selection', description: 'Remove the blue highlight rings.', input_schema: { type: 'object', properties: {} } },
  { name: 'set_visibility', description: 'Turn any map layer on or off. Keys: detention, security, military, airstrike (air raids), battle (ground battles and attacks), massacre, power, landmark (history); profiles (researched buildings); milprof (camps and weapons sites); reports (family reports); osm-hospitals, osm-schools, osm-govt, osm-police, osm-embassies, osm-mosques, osm-sights, osm-cemeteries, osm-military, osm-landuse, osm-buildings, osm-water, osm-oil (today). "only" shows exactly these.', input_schema: { type: 'object', properties: { only: arr({ type: 'string' }), show: arr({ type: 'string' }), hide: arr({ type: 'string' }) } } },
  { name: 'set_time', description: 'Filter the map by time. era: one of Ottoman, Italian colony, British rule, Kingdom of Libya, Revolution, Jamahiriya and terror, US raid and Lockerbie, UN sanctions, Opening to the West, 2011 uprising and war, After Gaddafi. Or year_from/year_to, or year (time cursor: earlier places fade, later ones hide), or play true, or all true.', input_schema: { type: 'object', properties: { era: { type: 'string' }, year_from: { type: 'integer' }, year_to: { type: 'integer' }, year: { type: 'integer' }, play: { type: 'boolean' }, all: { type: 'boolean' } } } },
  { name: 'open_area', description: 'Open the profile panel of an area, building or camp by id or name.', input_schema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } } },
  { name: 'open_encyclopedia', description: 'Open the Encyclopedia (full search) on a query. tab: all, place, area, doc or event.', input_schema: { type: 'object', properties: { query: { type: 'string' }, tab: { type: 'string', enum: ['all', 'place', 'area', 'doc', 'event'] } } } },
  { name: 'start_report', description: 'Open the Add to map form for the reader, prefilled, when they want to record a place or a memory. category: military, checkpoint, prison, security, event, landmark, home, other.', input_schema: { type: 'object', properties: { lat: { type: 'number' }, lon: { type: 'number' }, category: { type: 'string' }, title: { type: 'string' }, notes: { type: 'string' } } } },
  { name: 'suggest_request', description: 'Show the reader a form to ask the map maintainer to research or add something.', input_schema: { type: 'object', properties: { title: { type: 'string' }, details: { type: 'string' } }, required: ['title', 'details'] } }
];
TOOLS[TOOLS.length - 1].cache_control = { type: 'ephemeral' };
const WEB_SEARCH = { type: 'web_search_20250305', name: 'web_search', max_uses: 3 };

const MAX_PER_MINUTE = 40;
const hits = new Map();

async function creditInfo(env) {
  const loaded = parseFloat(env.CREDIT_LOADED);
  if (!env.ATLAS_KV || !(loaded > 0)) return { tracked: false };
  const spent = parseFloat(await env.ATLAS_KV.get('spent_usd')) || 0;
  const remaining = Math.max(0, loaded - spent);
  const warnBelow = parseFloat(env.LOW_CREDIT_WARNING) || 10;
  return { tracked: true, remaining: Math.round(remaining * 100) / 100, low: remaining < warnBelow, out: remaining <= 0.05 };
}

// A hard stop, enforced here and not only shown as a warning: once today's tracked AI spending reaches the ceiling,
// AI requests are refused until midnight UTC. DAILY_AI_LIMIT_USD sets it (default 3; 0 switches the ceiling off).
async function overDailyLimit(env) {
  const raw = env.DAILY_AI_LIMIT_USD, limit = raw == null || raw === '' ? 3 : parseFloat(raw);
  if (!(limit > 0)) return null;
  let spent = null;
  try { const db = await statsDb(env); if (db) { const r = await db.prepare('SELECT COALESCE(SUM(cost), 0) AS c FROM ai WHERE day = ?').bind(dayOf(Date.now())).first(); spent = r ? r.c : 0; } } catch {}
  if (spent == null && env.ATLAS_KV) spent = parseFloat(await env.ATLAS_KV.get('spent_day:' + dayOf(Date.now()))) || 0;
  return spent != null && spent >= limit ? { limit, spent: Math.round(spent * 100) / 100 } : null;
}

async function recordSpend(env, u, kind) {
  if (!env.ATLAS_KV || !u) return;
  const pin = parseFloat(env.PRICE_IN) || 2, pout = parseFloat(env.PRICE_OUT) || 10;
  const cost = (u.searches || 0) * 0.01 + ((u.input_tokens || 0) * pin + (u.cache_creation_input_tokens || 0) * pin * 1.25 + (u.cache_read_input_tokens || 0) * pin * 0.1 + (u.output_tokens || 0) * pout) / 1e6;
  const spent = parseFloat(await env.ATLAS_KV.get('spent_usd')) || 0;
  await env.ATLAS_KV.put('spent_usd', String(spent + cost));
  if (!env.STATS) { const dk = 'spent_day:' + dayOf(Date.now()); await env.ATLAS_KV.put(dk, String((parseFloat(await env.ATLAS_KV.get(dk)) || 0) + cost), { expirationTtl: 172800 }); }
  try {
    const db = await statsDb(env), t = Date.now();
    if (db) await db.prepare('INSERT INTO ai (ts, day, kind, cost, input, output, searches) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(t, dayOf(t), kind || 'ai', cost, (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), u.output_tokens || 0, u.searches || 0).run();
  } catch {}
}

/* ---------- visitor statistics (D1, bound as STATS) ---------- */
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const STATS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (ts INTEGER NOT NULL, day TEXT NOT NULL, vid TEXT, kind TEXT NOT NULL, item TEXT, name TEXT, country TEXT, region TEXT, city TEXT, org TEXT, device TEXT, ref TEXT, lang TEXT, family INTEGER DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS events_day ON events(day, kind)`,
  `CREATE INDEX IF NOT EXISTS events_item ON events(kind, item)`,
  `CREATE TABLE IF NOT EXISTS ai (ts INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT, cost REAL, input INTEGER, output INTEGER, searches INTEGER)`,
  `CREATE INDEX IF NOT EXISTS ai_day ON ai(day)`,
  `CREATE TABLE IF NOT EXISTS reqs (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind))`,
  `CREATE TABLE IF NOT EXISTS emails (ts INTEGER NOT NULL, day TEXT NOT NULL, ok INTEGER, info TEXT)`,
  // review queue (public/review.html): candidates are loaded by scripts/build-review.mjs; decisions are the owner's
  `CREATE TABLE IF NOT EXISTS cand (id TEXT PRIMARY KEY, kind TEXT NOT NULL, region TEXT, name TEXT, date TEXT, docs INTEGER, found INTEGER, score INTEGER, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS decision (id TEXT PRIMARY KEY, verdict TEXT NOT NULL, reason TEXT, note TEXT, at INTEGER)`,
  // how long the owner spent on each candidate before deciding (milliseconds the page was open and visible, capped), for the weekly report
  `CREATE TABLE IF NOT EXISTS rtime (id TEXT PRIMARY KEY, ms INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS cand_score ON cand(score DESC)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, at INTEGER NOT NULL, cat TEXT, held INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS reports_at ON reports(at)`,
  // wrong-password attempts, by a keyed hash of the address (never the address)
  `CREATE TABLE IF NOT EXISTS fails (who TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS fails_who ON fails(who, at)`,
  // correction and removal requests from anyone (public/corrections.html); "who" is a keyed hash, only for the daily limit
  `CREATE TABLE IF NOT EXISTS corrections (id TEXT PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, item TEXT, name TEXT, text TEXT, contact TEXT, who TEXT, done INTEGER DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS corrections_who ON corrections(who, at)`,
  // the claim model (archive/model): loaded by the owner from public/data/model.json, read by anyone. Every row carries the
  // version it was loaded as; readers use only the version named in meta('model'), so a half-finished load is never seen
  `CREATE TABLE IF NOT EXISTS m_subject (v TEXT NOT NULL, uid TEXT NOT NULL, id TEXT, class TEXT, region TEXT, name TEXT, lat REAL, lon REAL, r REAL, y0 INTEGER, y1 INTEGER, level TEXT, grp TEXT, PRIMARY KEY (v, uid))`,
  `CREATE TABLE IF NOT EXISTS m_source (v TEXT NOT NULL, id TEXT NOT NULL, url TEXT, title TEXT, origin TEXT, fetched TEXT, archived TEXT, PRIMARY KEY (v, id))`,
  `CREATE TABLE IF NOT EXISTS m_claim (v TEXT NOT NULL, id TEXT NOT NULL, subject TEXT NOT NULL, field TEXT, source TEXT, cite TEXT, statement TEXT, date TEXT, level TEXT, passage TEXT, reliability TEXT, credibility INTEGER, reviewed TEXT, PRIMARY KEY (v, id))`,
  `CREATE INDEX IF NOT EXISTS m_claim_subject ON m_claim(v, subject)`,
  `CREATE INDEX IF NOT EXISTS m_claim_source ON m_claim(v, source)`
];
let statsReady = null;
async function statsDb(env) {
  if (!env.STATS) return null;
  // the review table gained a region column after it was first created; add it to an older table (fails harmlessly if it is there)
  if (!statsReady) statsReady = env.STATS.batch(STATS_SCHEMA.map((q) => env.STATS.prepare(q)))
    .then(() => env.STATS.prepare('ALTER TABLE cand ADD COLUMN region TEXT').run().catch(() => {}))
    .catch((e) => { statsReady = null; throw e; });
  await statsReady;
  return env.STATS;
}
// run work after the response is sent, never failing the request
function later(ctx, p) { const q = Promise.resolve(p).catch(() => {}); if (ctx && ctx.waitUntil) ctx.waitUntil(q); return q; }
async function countRequest(env, kind) {
  const db = await statsDb(env); if (!db) return;
  await db.prepare('INSERT INTO reqs (day, kind, n) VALUES (?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET n = n + 1').bind(dayOf(Date.now()), kind).run();
}
/* The relay. The map's own address (tripoli.gordonelnagar.dev) lives in a second Cloudflare account that holds no
   secrets, so its Worker (wrangler.home.jsonc: RELAY_TO) passes sign-in, sign-out and /api to this one, which does
   the work. RELAY_KEY, a random value set as a secret on both Workers, proves a request came through the relay, so
   only then is the visitor's own address taken from X-Atlas-Client-IP (otherwise every relayed visitor would share
   the relay's address, and one person's wrong passwords would lock everyone out). */
function isRelay(request, env) { const k = env.RELAY_KEY, got = request.headers.get('X-Atlas-Relay'); return !!k && k.length >= 32 && got === k; }
function clientIp(request, env) { return (isRelay(request, env) && request.headers.get('X-Atlas-Client-IP')) || request.headers.get('CF-Connecting-IP') || null; }
async function relay(request, env, url) {
  const h = new Headers(request.headers);
  for (const k of [...h.keys()]) if (k === 'host' || k.startsWith('cf-') || k.startsWith('x-atlas-')) h.delete(k);
  if (env.RELAY_KEY) { h.set('X-Atlas-Relay', env.RELAY_KEY); h.set('X-Atlas-Client-IP', request.headers.get('CF-Connecting-IP') || ''); }
  const init = { method: request.method, headers: h, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.arrayBuffer();   // at most a few MB (api() refuses more)
  let res;
  try { res = await fetch(env.RELAY_TO.replace(/\/+$/, '') + url.pathname + url.search, init); }
  catch { return new Response('The AI service is not reachable right now.', { status: 502, headers: { ...SECURITY, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }); }
  return new Response(res.body, res);   // status, Location and Set-Cookie pass through unchanged (both are relative / host-only)
}
async function visitorId(env, request) {
  const raw = (clientIp(request, env) || '') + '|' + (request.headers.get('User-Agent') || '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('visitor:' + (env.STATS_SALT || env.FAMILY_CODE || 'atlas')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  return [...sig.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function deviceOf(ua) { ua = String(ua || ''); return /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua) ? 'tablet' : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'phone' : 'computer'; }
const trackHits = new Map();
const TRACK_KINDS = ['visit', 'open', 'story', 'search'];

/* ---------- email to the owner when someone adds to the map ---------- */
async function alertNewReport(env, item, origin) {
  if (!env.RESEND_API_KEY || !env.ALERT_EMAIL) return;
  const CAT_NAMES = { military: 'Military site', checkpoint: 'Checkpoint', prison: 'Prison', security: 'Security site', event: 'Event', landmark: 'Landmark', home: 'Home (family only)', remember: 'Memory of a person', other: 'Other' };
  const lines = [
    ['Type', CAT_NAMES[item.cat] || item.cat], ['About', item.targetName || ''], ['When', item.when], ['Added by', item.by || 'not given'],
    ['How they know', { saw: 'Saw it myself', family: 'Told by family or friends', read: 'Read or heard it', unsure: 'Not sure' }[item.how] || ''],
    ['Source', item.src], ['Place', item.lat != null ? item.lat + ', ' + item.lon : ''], ['Photos / voice', item.media && item.media.length ? String(item.media.length) : '']
  ].filter((x) => x[1]);
  const subject = 'New on the Tripoli map: ' + item.title;
  const text = `Someone added to the map.\n\n${item.title}\n\n${lines.map((x) => x[0] + ': ' + x[1]).join('\n')}\n\n${item.text}\n\nMap: ${origin}/\nReview or remove it: ${origin}/requests.html\nVisitors and costs: ${origin}/stats.html`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;line-height:1.5"><p style="color:#666;margin:0 0 8px">Someone added to the map.</p><h2 style="margin:0 0 12px">${escHtml(item.title)}</h2>`
    + `<table style="border-collapse:collapse;margin-bottom:12px">${lines.map((x) => `<tr><td style="color:#666;padding:2px 12px 2px 0;vertical-align:top">${escHtml(x[0])}</td><td style="padding:2px 0">${escHtml(x[1])}</td></tr>`).join('')}</table>`
    + `<p style="white-space:pre-wrap;border-left:3px solid #ccc;padding-left:12px">${escHtml(item.text)}</p>`
    + `<p><a href="${origin}/">Open the map</a> · <a href="${origin}/requests.html">Review or remove it</a> · <a href="${origin}/stats.html">Visitors and costs</a></p></div>`;
  let ok = 0, info = '';
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.ALERT_FROM || 'Tripoli: Open Source <onboarding@resend.dev>', to: String(env.ALERT_EMAIL).split(',').map((x) => x.trim()).filter(Boolean), subject, text, html })
    });
    ok = r.ok ? 1 : 0; info = r.ok ? 'sent' : clip(await r.text(), 300);
  } catch (e) { info = clip(e && e.message, 300); }
  try { const db = await statsDb(env), t = Date.now(); if (db) await db.prepare('INSERT INTO emails (ts, day, ok, info) VALUES (?, ?, ?, ?)').bind(t, dayOf(t), ok, info).run(); } catch {}
}

/* ---------- the owner dashboard's numbers ---------- */
/* ---------- public analytics: counts only, for the page everyone can open (public/analytics.html) ---------- */
// What it shows: visitors and visits per day, and the most-opened entries. What it never shows: addresses, places, devices, search
// words, who is family, people or family reports, or any entry opened by fewer than PUBLIC_MIN different visitors (a small count could point at one person).
// Names are not sent: the page labels the ids from its own data, so nothing a visitor typed can appear on it. Family sign-ins are left out.
const PUBLIC_MIN = 5, PUBLIC_DAYS = 30; let publicCache = null;
async function publicStats(env) {
  if (publicCache && Date.now() - publicCache.at < 600000) return publicCache.v;
  const db = await statsDb(env).catch(() => null);
  if (!db) return { error: 'Statistics are not available.' };
  const t = Date.now(), today = dayOf(t), since = dayOf(t - (PUBLIC_DAYS - 1) * 86400000), q = (s, ...a) => db.prepare(s).bind(...a);
  const r = (await db.batch([
    q("SELECT day, COUNT(*) AS visits, COUNT(DISTINCT vid) AS visitors FROM events WHERE kind = 'visit' AND family = 0 AND day >= ? GROUP BY day ORDER BY day", since),
    q("SELECT COUNT(*) AS visits, COUNT(DISTINCT vid) AS visitors FROM events WHERE kind = 'visit' AND family = 0 AND day >= ?", since),
    q("SELECT item, COUNT(*) AS views, COUNT(DISTINCT vid) AS visitors FROM events WHERE kind IN ('open', 'story') AND family = 0 AND day >= ? AND (item LIKE 'site:%' OR item LIKE 'area:%' OR item LIKE 'story:%') GROUP BY item HAVING COUNT(DISTINCT vid) >= ? ORDER BY visitors DESC, views DESC LIMIT 15", since, PUBLIC_MIN),
    q("SELECT MIN(day) AS first FROM events WHERE kind = 'visit' AND family = 0")
  ])).map((x) => x.results || []);
  const v = { days: PUBLIC_DAYS, since, today, firstDay: (r[3][0] || {}).first || null, minVisitors: PUBLIC_MIN, totals: r[1][0] || { visits: 0, visitors: 0 }, daily: r[0], top: r[2] };
  publicCache = { at: Date.now(), v };
  return v;
}

/* ---------- family reports: one database row per report (PRD s13); older ones were a single value in KV ---------- */
// The whole report is kept as JSON in `data` (with the hash of its removal token, which is never sent out); id, time, category and the
// held flag are columns so the owner can count and filter without opening every report. Without the database the Worker still works
// from the KV value, as before. The first read after this change copies any reports found in KV into rows (the KV value is left
// in place as a backup and is no longer written).
async function reportsAll(env) {
  const db = env.STATS ? await statsDb(env).catch(() => null) : null;
  if (!db) { try { return JSON.parse(await env.ATLAS_KV.get('reports:v1')) || []; } catch { return []; } }
  const done = await db.prepare("SELECT v FROM meta WHERE k = 'reports_migrated'").first();
  if (!done) {
    let old = []; try { old = JSON.parse(await env.ATLAS_KV.get('reports:v1')) || []; } catch {}
    const ins = db.prepare('INSERT OR IGNORE INTO reports (id, at, cat, held, data) VALUES (?, ?, ?, ?, ?)');
    if (old.length) await db.batch(old.map((x) => ins.bind(String(x.id), x.at || 0, x.cat || 'other', x.held ? 1 : 0, JSON.stringify(x))));
    await db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('reports_migrated', ?)").bind(String(old.length)).run();
  }
  const rows = (await db.prepare('SELECT data FROM reports ORDER BY at, id LIMIT 3000').all()).results || [];
  return rows.map((r) => { try { return JSON.parse(r.data); } catch { return null; } }).filter(Boolean);
}
async function reportPut(env, item) {
  const db = env.STATS ? await statsDb(env).catch(() => null) : null;
  if (!db) { const l = await reportsAll(env); const i = l.findIndex((x) => x.id === item.id); if (i >= 0) l[i] = item; else l.push(item); await env.ATLAS_KV.put('reports:v1', JSON.stringify(l.slice(-3000))); return; }
  await reportsAll(env); // make sure any older reports are in the table first
  await db.prepare('INSERT OR REPLACE INTO reports (id, at, cat, held, data) VALUES (?, ?, ?, ?, ?)').bind(String(item.id), item.at || 0, item.cat || 'other', item.held ? 1 : 0, JSON.stringify(item)).run();
}
async function reportDrop(env, id) {
  const db = env.STATS ? await statsDb(env).catch(() => null) : null;
  if (!db) { const l = await reportsAll(env); await env.ATLAS_KV.put('reports:v1', JSON.stringify(l.filter((x) => x.id !== id))); return; }
  await reportsAll(env);
  await db.prepare('DELETE FROM reports WHERE id = ?').bind(String(id)).run();
}

/* ---------- owner review queue: candidates found in the archive, each approved, rejected or put off by the owner ---------- */
const VERDICTS = ['approve', 'unplaced', 'reject', 'defer'];
const REVIEW_MS_CAP = 600000; // a candidate left open longer than ten minutes counts as ten: the page was probably abandoned, not read
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
// ISO week of a timestamp, as 2026-W47 (weeks start on Monday, UTC)
const weekOf = (t) => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); const y = d.getUTCFullYear(), n = Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7); return y + '-W' + String(n).padStart(2, '0'); };
async function ownerReview(env, r) {
  const db = await statsDb(env).catch(() => null);
  if (!db) return { error: 'The database is not connected.' };
  r = r && typeof r === 'object' ? r : {};
  if (r.decide) {
    const id = clip(r.decide.id, 24), v = String(r.decide.verdict || '');
    if (!id) return { error: 'Bad request' };
    if (v === 'clear') await db.batch([db.prepare('DELETE FROM decision WHERE id = ?').bind(id), db.prepare('DELETE FROM rtime WHERE id = ?').bind(id)]);
    else if (VERDICTS.includes(v)) {
      const ms = Number(r.decide.ms), stmts = [db.prepare('INSERT OR REPLACE INTO decision (id, verdict, reason, note, at) VALUES (?, ?, ?, ?, ?)').bind(id, v, clip(r.decide.reason, 60), clip(r.decide.note, 800), Date.now())];
      if (Number.isFinite(ms) && ms >= 0) stmts.push(db.prepare('INSERT OR REPLACE INTO rtime (id, ms) VALUES (?, ?)').bind(id, Math.min(Math.round(ms), REVIEW_MS_CAP)));
      await db.batch(stmts);
    }
    else return { error: 'Bad request' };
    return { ok: true };
  }
  if (r.get) {
    const row = await db.prepare('SELECT c.data, d.verdict, d.reason, d.note, d.at FROM cand c LEFT JOIN decision d ON d.id = c.id WHERE c.id = ?').bind(clip(r.get, 24)).first();
    if (!row) return { error: 'Not found' };
    let cand = null; try { cand = JSON.parse(row.data); } catch {}
    return { cand, decision: row.verdict ? { verdict: row.verdict, reason: row.reason, note: row.note, at: row.at } : null };
  }
  if (r.report) {
    // decisions by week, every rejection with its reason, and the time spent per candidate (PRD s10, s12)
    const [dec, tm] = await db.batch([
      db.prepare('SELECT d.id, d.verdict, d.reason, d.note, d.at, c.kind, c.name, c.date, c.region FROM decision d LEFT JOIN cand c ON c.id = d.id ORDER BY d.at DESC LIMIT 5000'),
      db.prepare('SELECT t.ms, d.verdict FROM rtime t JOIN decision d ON d.id = t.id')
    ]);
    const rows = dec.results || [], times = tm.results || [], weeks = {}, reasons = {};
    for (const x of rows) { const k = weekOf(x.at), w = weeks[k] || (weeks[k] = { week: k, decided: 0, approve: 0, unplaced: 0, reject: 0, defer: 0 }); w.decided++; w[x.verdict]++; if (x.verdict === 'reject') { const q = x.reason || 'no reason given'; reasons[q] = (reasons[q] || 0) + 1; } }
    const ms = times.map((x) => x.ms), byVerdict = {};
    for (const v of VERDICTS) { const a = times.filter((x) => x.verdict === v).map((x) => x.ms); if (a.length) byVerdict[v] = { n: a.length, medianMs: median(a) }; }
    return { report: {
      decided: rows.length,
      weeks: Object.values(weeks).sort((a, b) => (a.week < b.week ? 1 : -1)),
      rejected: rows.filter((x) => x.verdict === 'reject').slice(0, 1000).map((x) => ({ id: x.id, kind: x.kind, name: x.name, date: x.date, region: x.region, reason: x.reason || '', note: x.note || '', at: x.at })),
      reasons: Object.entries(reasons).map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n),
      time: { measured: ms.length, unmeasured: rows.length - ms.length, medianMs: median(ms), meanMs: ms.length ? Math.round(ms.reduce((s, v) => s + v, 0) / ms.length) : null, totalMs: ms.reduce((s, v) => s + v, 0), capMs: REVIEW_MS_CAP, byVerdict }
    } };
  }
  if (r.export) {
    const rows = await db.prepare("SELECT c.data, d.verdict, d.note, d.at FROM decision d JOIN cand c ON c.id = d.id WHERE d.verdict IN ('approve', 'unplaced') ORDER BY d.at").all();
    return { approved: (rows.results || []).map((x) => { let c = null; try { c = JSON.parse(x.data); } catch {} return { verdict: x.verdict, note: x.note, at: x.at, cand: c }; }) };
  }
  const status = ['open', 'all'].concat(VERDICTS).includes(r.status) ? r.status : 'open';
  const kind = ['place', 'event', 'speech'].includes(r.kind) ? r.kind : '';
  const where = [], args = [];
  if (status === 'open') where.push('d.id IS NULL'); else if (status !== 'all') { where.push('d.verdict = ?'); args.push(status); }
  if (kind) { where.push('c.kind = ?'); args.push(kind); }
  const region = clip(r.region, 24).replace(/[^a-z-]/g, '');
  if (region) { where.push('c.region = ?'); args.push(region); }
  if (r.q) { where.push('(c.name LIKE ? OR c.date LIKE ?)'); const q = '%' + clip(r.q, 60).replace(/[%_]/g, '') + '%'; args.push(q, q); }
  if (r.multi) where.push('c.docs > 1');
  const W = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const offset = Math.max(0, parseInt(r.offset, 10) || 0);
  const [list, counts] = await db.batch([
    db.prepare('SELECT c.id, c.kind, c.name, c.date, c.docs, c.found, c.score, d.verdict FROM cand c LEFT JOIN decision d ON d.id = c.id' + W + ' ORDER BY c.score DESC, c.date LIMIT 100 OFFSET ?').bind(...args, offset),
    db.prepare("SELECT COALESCE(d.verdict, 'open') AS v, c.kind AS kind, COUNT(*) AS n FROM cand c LEFT JOIN decision d ON d.id = c.id" + (region ? ' WHERE c.region = ?' : '') + ' GROUP BY v, c.kind').bind(...(region ? [region] : []))
  ]);
  let funnel = null; try { const m = await db.prepare("SELECT v FROM meta WHERE k = 'funnel'").first(); funnel = m ? JSON.parse(m.v) : null; } catch {}
  return { items: list.results || [], counts: counts.results || [], offset, funnel };
}

async function ownerStats(env, body) {
  const days = Math.min(365, Math.max(1, parseInt(body.days, 10) || 30));
  const t = Date.now(), today = dayOf(t), since = dayOf(t - (days - 1) * 86400000), month = today.slice(0, 8) + '01';
  const spentAll = env.ATLAS_KV ? parseFloat(await env.ATLAS_KV.get('spent_usd')) || 0 : 0;
  const out = { days, since, today, month, credit: await creditInfo(env), aiSpentAllTime: spentAll, plan: String(env.CF_PLAN || 'free').toLowerCase(),
    email: { configured: !!(env.RESEND_API_KEY && env.ALERT_EMAIL) } };
  const db = await statsDb(env).catch(() => null);
  if (!db) return { ...out, error: 'The statistics database is not connected.' };
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const V = `FROM events WHERE kind = 'visit' AND day >= ?`;
  const r = (await db.batch([
    q(`SELECT day, COUNT(*) AS visits, COUNT(DISTINCT vid) AS visitors ${V} GROUP BY day ORDER BY day`, since),                                  // 0
    q(`SELECT day, COUNT(*) AS n FROM events WHERE kind IN ('open', 'story') AND day >= ? GROUP BY day ORDER BY day`, since),                  // 1
    q(`SELECT item, MAX(name) AS name, COUNT(*) AS n, COUNT(DISTINCT vid) AS u FROM events WHERE kind IN ('open', 'story') AND day >= ? GROUP BY item ORDER BY n DESC LIMIT 25`, since), // 2
    q(`SELECT country AS k, COUNT(DISTINCT vid) AS u, COUNT(*) AS n ${V} GROUP BY country ORDER BY u DESC, n DESC LIMIT 15`, since),            // 3
    q(`SELECT city || CASE WHEN country <> '' THEN ', ' || country ELSE '' END AS k, COUNT(DISTINCT vid) AS u, COUNT(*) AS n ${V} AND city <> '' GROUP BY city, country ORDER BY u DESC, n DESC LIMIT 15`, since), // 4
    q(`SELECT org AS k, COUNT(DISTINCT vid) AS u, COUNT(*) AS n ${V} AND org <> '' GROUP BY org ORDER BY u DESC, n DESC LIMIT 12`, since),     // 5
    q(`SELECT device AS k, COUNT(DISTINCT vid) AS u, COUNT(*) AS n ${V} GROUP BY device ORDER BY u DESC`, since),                              // 6
    q(`SELECT ref AS k, COUNT(DISTINCT vid) AS u, COUNT(*) AS n ${V} AND ref <> '' GROUP BY ref ORDER BY n DESC LIMIT 10`, since),             // 7
    q(`SELECT CAST(strftime('%H', ts / 1000, 'unixepoch') AS INTEGER) AS h, COUNT(*) AS n ${V} GROUP BY h ORDER BY h`, since),                 // 8
    q(`SELECT family AS k, COUNT(DISTINCT vid) AS u, COUNT(*) AS n ${V} GROUP BY family`, since),                                              // 9
    q(`SELECT COUNT(*) AS visits, COUNT(DISTINCT vid) AS visitors ${V}`, since),                                                                // 10
    q(`SELECT COUNT(*) AS n FROM (SELECT vid ${V} GROUP BY vid HAVING COUNT(DISTINCT day) > 1)`, since),                                        // 11
    q(`SELECT day, SUM(cost) AS cost, COUNT(*) AS calls FROM ai WHERE day >= ? GROUP BY day ORDER BY day`, since),                             // 12
    q(`SELECT COALESCE(SUM(cost), 0) AS cost, COUNT(*) AS calls FROM ai WHERE day >= ?`, month),                                               // 13
    q(`SELECT COALESCE(SUM(cost), 0) AS cost, COUNT(*) AS calls FROM ai WHERE day >= ?`, since),                                               // 14
    q(`SELECT day, SUM(n) AS n FROM reqs WHERE day >= ? GROUP BY day ORDER BY day`, since),                                                    // 15
    q(`SELECT kind, n FROM reqs WHERE day = ? ORDER BY n DESC`, today),                                                                        // 16
    q(`SELECT COALESCE(SUM(n), 0) AS n FROM reqs WHERE day >= ?`, month),                                                                      // 17
    q(`SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS ok FROM emails WHERE day >= ?`, month),                                                   // 18
    q(`SELECT ts, ok, info FROM emails ORDER BY ts DESC LIMIT 1`),                                                                             // 19
    q(`SELECT (SELECT COUNT(*) FROM events WHERE day = ?1) + (SELECT COUNT(*) FROM ai WHERE day = ?1) + (SELECT COALESCE(SUM(n), 0) FROM reqs WHERE day = ?1) + (SELECT COUNT(*) FROM emails WHERE day = ?1) AS n`, today), // 20
    q(`SELECT COUNT(*) AS n FROM events WHERE day = ? AND kind = 'visit'`, today)                                                              // 21
  ])).map((x) => x.results || []);
  const reqMonth = (r[17][0] || {}).n || 0;
  const aiMonth = (r[13][0] || {}).cost || 0;
  const cfMonth = out.plan === 'paid' ? 5 + Math.max(0, reqMonth - 10e6) / 1e6 * 0.30 : 0;
  return { ...out,
    daily: r[0], opensDaily: r[1], top: r[2], countries: r[3], cities: r[4], orgs: r[5], devices: r[6], refs: r[7], hours: r[8], audience: r[9],
    totals: { ...(r[10][0] || {}), returning: (r[11][0] || {}).n || 0, visitsToday: (r[21][0] || {}).n || 0 },
    aiDaily: r[12], aiMonth: r[13][0], aiPeriod: r[14][0],
    reqsDaily: r[15], reqsToday: r[16], reqsMonth: reqMonth, d1WritesToday: (r[20][0] || {}).n || 0,
    emailsMonth: r[18][0], lastEmail: r[19][0] || null,
    cost: { aiMonth, cloudflareMonth: cfMonth, emailMonth: 0, totalMonth: aiMonth + cfMonth } };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

async function callClaude(env, payload) {
  return fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: env.MODEL || 'claude-sonnet-5-5', ...payload })
  });
}

// Calls Claude with web search available; continues paused turns and falls back without search if it is not enabled.
async function askClaude(env, payload, search) {
  const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, searches: 0 };
  const tools = (payload.tools || []).concat(search ? [WEB_SEARCH] : []);
  let messages = payload.messages.slice(), content = [], data = null;
  for (let round = 0; round < 4; round++) {
    let r = await callClaude(env, { ...payload, messages, tools: tools.length ? tools : undefined });
    if (!r.ok) {
      const err = await r.text();
      if (search && /web_search|web search|not enabled|not available/i.test(err)) return askClaude(env, payload, false);
      return { error: err, status: r.status };
    }
    data = await r.json();
    for (const k of Object.keys(usage)) usage[k] += (data.usage && data.usage[k]) || 0;
    usage.searches += (data.usage && data.usage.server_tool_use && data.usage.server_tool_use.web_search_requests) || 0;
    content = content.concat(data.content || []);
    if (data.stop_reason !== 'pause_turn') break;
    messages = payload.messages.concat([{ role: 'assistant', content }]);
  }
  const sources = [], seen = new Set();
  for (const b of content) for (const c of (b.type === 'text' && b.citations) || []) {
    if (c.url && !seen.has(c.url)) { seen.add(c.url); sources.push({ title: clip(c.title || c.url, 160), url: c.url }); }
  }
  return { content, stop_reason: data && data.stop_reason, usage, sources: sources.slice(0, 8) };
}

function splitFollowups(text) {
  const m = text.split(/\n\s*\**FOLLOW-UPS:?\**\s*\n/i);
  if (m.length < 2) return { text: text.trim(), followups: [] };
  const followups = m[1].split('\n').map((l) => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim()).filter((l) => l.length > 4).slice(0, 3);
  return { text: m[0].trim(), followups };
}

// Accept only plain conversation turns, tool calls and tool results, within size limits.
function cleanMessages(list) {
  if (!Array.isArray(list)) return [];
  let out = [];
  for (const m of list.slice(-40)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    if (typeof m.content === 'string') { if (m.content.trim()) out.push({ role: m.role, content: clip(m.content, 4000) }); continue; }
    if (!Array.isArray(m.content)) continue;
    const blocks = [];
    for (const b of m.content.slice(0, 24)) {
      if (!b) continue;
      if (b.type === 'text' && String(b.text || '').trim()) blocks.push({ type: 'text', text: clip(b.text, 4000) });
      else if (b.type === 'tool_use' && m.role === 'assistant') blocks.push({ type: 'tool_use', id: clip(b.id, 100), name: clip(b.name, 64), input: b.input && typeof b.input === 'object' ? b.input : {} });
      else if (b.type === 'tool_result' && m.role === 'user') blocks.push({ type: 'tool_result', tool_use_id: clip(b.tool_use_id, 100), content: clip(typeof b.content === 'string' ? b.content : JSON.stringify(b.content), 6000), is_error: !!b.is_error });
    }
    if (blocks.length) out.push({ role: m.role, content: blocks });
  }
  const startsClean = (m) => m.role === 'user' && (typeof m.content === 'string' || !m.content.some((b) => b.type === 'tool_result'));
  while (out.length && !startsClean(out[0])) out.shift();
  while (JSON.stringify(out).length > 90000 && out.length > 1) {
    out.shift();
    while (out.length && !startsClean(out[0])) out.shift();
  }
  return out;
}

/* ---------- the password gate ---------- */
const COOKIE = 'tos_session';
const HINT = 'atlas_family'; // readable by the map; only decides which buttons to show, never grants anything
const SESSION_DAYS = 180;
const MAX_FAILS = 8, FAIL_WINDOW = 900; // 8 wrong passwords per 15 minutes per connection
const failMem = new Map();
const norm = (v) => String(v || '').trim().toLowerCase();
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function sessionKey(env) {
  const material = env.SESSION_SECRET || ('derived:' + (env.ANTHROPIC_API_KEY || '') + ':' + (env.OWNER_CODE || ''));
  return crypto.subtle.importKey('raw', enc.encode(material), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
async function signSession(env, exp) {
  // The family password is part of what is signed, so changing it logs everyone out.
  return hex(await crypto.subtle.sign('HMAC', await sessionKey(env), enc.encode('v1.' + exp + '.' + norm(env.FAMILY_CODE))));
}
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/* ---------- people with access: an email address and a code the owner gave them (owner, 4 Dec 2026) ----------
   The owner adds and removes people on the board. The Worker keeps each person's email, name and a salted, stretched hash of
   their code (PBKDF2-SHA256), never the code. A session cookie names the person and is signed over that hash, so removing a
   person or changing their code ends their sessions. Until the first person is added, the old shared password still works;
   from then on it does not. */
const ACCOUNTS = 'accounts', MAX_ACCOUNTS = 60, PBKDF2_ROUNDS = 100000;
const normEmail = (v) => String(v || '').trim().toLowerCase().slice(0, 120);
const normCode = (v) => String(v || '').toLowerCase().replace(/[\s-]+/g, '');
const emailOk = (e) => /^[^\s@<>"']{1,64}@[a-z0-9.-]{1,80}\.[a-z]{2,24}$/.test(e);
async function accountsGet(env) { if (!env.ATLAS_KV) return []; try { const v = JSON.parse((await env.ATLAS_KV.get(ACCOUNTS)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
async function codeHash(code, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(normCode(code)), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map((x) => parseInt(x, 16)));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ROUNDS }, key, 256));
}
async function accountId(email) { return hex(await crypto.subtle.digest('SHA-256', enc.encode('acct:' + email))).slice(0, 16); }
function newCode() { const A = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(12)); let c = ''; for (let i = 0; i < 12; i++) c += A[r[i] % A.length] + (i === 3 || i === 7 ? '-' : ''); return c; }
// The owner can look a person's code up on the admin board, so the code is also kept sealed (AES-GCM, key from a Worker secret).
// Sign-in still checks the hash. A sealed code reads back only inside the Worker, and is returned only to the owner.
async function codeKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode('codes:' + (env.SESSION_SECRET || ('derived:' + (env.ANTHROPIC_API_KEY || '')))));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function codeSeal(env, code) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return hex(iv) + '.' + hex(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await codeKey(env), enc.encode(String(code))));
}
const unhex = (h) => new Uint8Array((String(h).match(/../g) || []).map((b) => parseInt(b, 16)));
async function codeOpen(env, sealed) {
  try { const [iv, ct] = String(sealed || '').split('.'); if (!ct) return ''; return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unhex(iv) }, await codeKey(env), unhex(ct))); } catch { return ''; }
}
async function accountMake(email, name, code) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return { id: await accountId(email), email, name: clip(name, 80), salt, hash: await codeHash(code, salt), added: new Date().toISOString().slice(0, 10) }; }
// the person an email and code belong to, or null. An unknown email costs the same work as a known one.
async function accountCheck(list, email, code) {
  const a = list.find((x) => x.email === normEmail(email));
  const h = await codeHash(code, a ? a.salt : '00'.repeat(16));
  return a && normCode(code).length >= 6 && sameText(h, a.hash) ? a : null;
}
async function signAccount(env, exp, a) { return hex(await crypto.subtle.sign('HMAC', await sessionKey(env), enc.encode('v2.' + exp + '.' + a.id + '.' + a.hash))); }
async function sessionOk(request, env) {
  const ck = request.headers.get('Cookie') || '';
  const m2 = ck.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=v2\\.(\\d+)\\.([0-9a-f]{16})\\.([0-9a-f]{64})'));
  if (m2) {
    if (Number(m2[1]) < Date.now()) return false;
    const a = (await accountsGet(env)).find((x) => x.id === m2[2]);
    return !!a && sameText(m2[3], await signAccount(env, m2[1], a));
  }
  if (!env.FAMILY_CODE) return false;
  const m = ck.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=v1\\.(\\d+)\\.([0-9a-f]{64})'));
  if (!m || Number(m[1]) < Date.now()) return false;
  if (!sameText(m[2], await signSession(env, m[1]))) return false;
  return (await accountsGet(env)).length === 0;   // the shared password ends when the first person is added
}
// The person's code goes to them by email (Resend). The code is in that one email and nowhere else: only its hash is kept.
async function mailCode(env, email, name, code, origin) {
  if (!env.RESEND_API_KEY) return 'off';
  const site = String(env.SITE_URL || origin || '').replace(/\/$/, ''), hi = name ? 'Hello ' + name + ',' : 'Hello,';
  const subject = 'Your access to Tripoli: Open Source';
  const text = `${hi}\n\nYou have been given access to the family side of Tripoli: Open Source.\n\nSign in here: ${site}/login\nEmail: ${email}\nCode: ${code}\n\nThe code is yours alone. Please do not pass it on. If you lose it, ask for a new one.`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;line-height:1.5"><p>${escHtml(hi)}</p><p>You have been given access to the family side of <b>Tripoli: Open Source</b>.</p>`
    + `<table style="border-collapse:collapse;margin:12px 0"><tr><td style="color:#666;padding:2px 12px 2px 0">Email</td><td>${escHtml(email)}</td></tr><tr><td style="color:#666;padding:2px 12px 2px 0">Code</td><td style="font:600 18px monospace;letter-spacing:.04em">${escHtml(code)}</td></tr></table>`
    + `<p><a href="${escHtml(site)}/login">Sign in</a></p><p style="color:#666">The code is yours alone. Please do not pass it on. If you lose it, ask for a new one.</p></div>`;
  let ok = 0, info = '';
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.ALERT_FROM || 'Tripoli: Open Source <onboarding@resend.dev>', to: [email], subject, text, html })
    });
    ok = r.ok ? 1 : 0; info = r.ok ? 'sent' : clip(await r.text(), 300);
  } catch (e) { info = clip(e && e.message, 300); }
  try { const db = await statsDb(env), t = Date.now(); if (db) await db.prepare('INSERT INTO emails (ts, day, ok, info) VALUES (?, ?, ?, ?)').bind(t, dayOf(t), ok, ok ? 'access code sent' : info).run(); } catch {}
  return ok ? 'sent' : (info || 'failed');
}
async function ownerAccounts(env, q, origin) {
  let list = await accountsGet(env); const op = String(q.op || 'list'), out = {};
  const email = normEmail(q.email);
  if (op === 'add') {
    if (!emailOk(email)) return { error: 'That email address does not look right.' };
    if (list.length >= MAX_ACCOUNTS && !list.some((x) => x.email === email)) return { error: 'The list is full.' };
    const code = q.code ? String(q.code) : newCode();
    if (normCode(code).length < 8) return { error: 'A code needs at least 8 letters or digits.' };
    const old = list.find((x) => x.email === email), a = await accountMake(email, q.name || (old && old.name) || '', code);
    a.sealed = await codeSeal(env, code); if (old) a.added = old.added;
    list = list.filter((x) => x.email !== email).concat([a]); out.code = q.code ? undefined : code; out.email = email;
    if (q.mail !== false) out.mailed = await mailCode(env, email, a.name, code, origin);
  } else if (op === 'remove') { list = list.filter((x) => x.email !== email); }
  else if (op === 'import') {   // an accounts file: people in it are added or updated; with replace, people not in it are removed
    const people = (Array.isArray(q.people) ? q.people : []).slice(0, MAX_ACCOUNTS), keep = [], bad = [];
    for (const p of people) {
      const e = normEmail(p && p.email), old = list.find((x) => x.email === e);
      if (!emailOk(e)) { bad.push(String((p && p.email) || '?').slice(0, 60)); continue; }
      if (p.code) { if (normCode(p.code).length < 8) { bad.push(e + ' (code too short)'); continue; } const a = await accountMake(e, p.name || '', p.code); a.sealed = await codeSeal(env, p.code); if (old) a.added = old.added; keep.push(a); }
      else if (old) keep.push({ ...old, name: clip(p.name || old.name, 80) });
      else bad.push(e + ' (no code)');
    }
    const named = new Set(keep.map((x) => x.email));
    list = (q.replace ? [] : list.filter((x) => !named.has(x.email))).concat(keep); out.skipped = bad;
  } else if (op !== 'list') return { error: 'Bad request' };
  if (op !== 'list') await env.ATLAS_KV.put(ACCOUNTS, JSON.stringify(list));
  out.people = (await Promise.all(list.map(async (x) => ({ email: x.email, name: x.name, added: x.added, code: await codeOpen(env, x.sealed) })))).sort((x, y) => (x.email < y.email ? -1 : 1));
  out.sharedPassword = list.length === 0 && !!env.FAMILY_CODE;
  return out;
}
// Wrong-password attempts are counted in D1 when it is bound, because the free plan allows only 1,000 KV writes a day
// and a burst of bad guesses must not be able to use them up. The address is stored only as a keyed hash.
async function failKey(env, ip) {
  const key = await crypto.subtle.importKey('raw', enc.encode('fails:' + (env.STATS_SALT || env.SESSION_SECRET || env.FAMILY_CODE || 'atlas')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(String(ip)))).slice(0, 24);
}
// The same keyed hash, under its own label, limits correction requests per address without storing the address.
async function corrKey(env, ip) {
  const key = await crypto.subtle.importKey('raw', enc.encode('corr:' + (env.STATS_SALT || env.SESSION_SECRET || env.FAMILY_CODE || 'atlas')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(String(ip)))).slice(0, 24);
}
const CORR_PER_DAY = 5, CORR_KINDS = ['correction', 'removal'];
async function correctionsList(db) {
  const r = await db.prepare('SELECT id, at, kind, item, name, text, contact, done FROM corrections ORDER BY done, at DESC LIMIT 200').all();
  return r.results || [];
}
async function failCount(env, ip) {
  try { const db = await statsDb(env); if (db) { const r = await db.prepare('SELECT COUNT(*) AS n FROM fails WHERE who = ? AND at > ?').bind(await failKey(env, ip), Date.now() - FAIL_WINDOW * 1000).first(); return r ? r.n : 0; } } catch {}
  const f = failMem.get(ip); return f && Date.now() - f.at < FAIL_WINDOW * 1000 ? f.n : 0;
}
async function noteFail(env, ip) {
  try { const db = await statsDb(env); if (db) { const now = Date.now();
    await db.batch([db.prepare('INSERT INTO fails (who, at) VALUES (?, ?)').bind(await failKey(env, ip), now), db.prepare('DELETE FROM fails WHERE at < ?').bind(now - 86400000)]); return; } } catch {}
  const f = failMem.get(ip), n = f && Date.now() - f.at < FAIL_WINDOW * 1000 ? f.n + 1 : 1;
  failMem.set(ip, { n, at: f && n > 1 ? f.at : Date.now() }); if (failMem.size > 5000) failMem.clear();
}
// passwords are compared in constant time, on fixed-length digests, so timing says nothing about how close a guess was
async function samePassword(given, real) {
  if (!real) return false;
  const d = async (v) => hex(await crypto.subtle.digest('SHA-256', enc.encode(norm(v))));
  return sameText(await d(given), await d(real));
}
/* ---------- the owner's passkey: the owner is recognised by a device of their own (WebAuthn), not by a typed word ----------
   Enrolment needs the owner password once on each device. After that the device signs a short-lived challenge with a key that
   never leaves it and is unlocked by its own fingerprint, face or PIN check; the Worker holds only the public half. A good
   signature earns an owner token for 12 hours, which the owner pages send in place of the password. Nothing here is a secret:
   the stored record is the credential id, its public key and the site it was made on. */
const OWNER_TOKEN_HOURS = 12, PASSKEYS = 'owner:passkeys', MAX_PASSKEYS = 8;
const b64uDec = (s) => { const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(t + '==='.slice((t.length + 3) % 4)); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const b64uEnc = (buf) => { let bin = ''; for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
async function ownerSig(env, text) { return hex(await crypto.subtle.sign('HMAC', await sessionKey(env), enc.encode('owner.' + text + '.' + norm(env.OWNER_CODE)))); }
async function ownerToken(env) { const exp = Date.now() + OWNER_TOKEN_HOURS * 3600000; return { token: 'o1.' + exp + '.' + (await ownerSig(env, 'tok.' + exp)), exp }; }
async function ownerTokenOk(env, t) {
  const m = String(t || '').match(/^o1\.(\d{13})\.([0-9a-f]{64})$/);
  if (!m || !env.OWNER_CODE || Number(m[1]) < Date.now()) return false;
  return sameText(m[2], await ownerSig(env, 'tok.' + m[1]));
}
// the owner: the password, or a token earned with the passkey
async function isOwnerRequest(request, env) {
  return (await samePassword(request.headers.get('X-Owner-Code'), env.OWNER_CODE)) || (await ownerTokenOk(env, request.headers.get('X-Owner-Token')));
}
async function passkeyChallenge(env) { const c = (Date.now() + 300000) + '.' + hex(crypto.getRandomValues(new Uint8Array(16))); return c + '.' + (await ownerSig(env, 'chal.' + c)); }
async function passkeyChallengeOk(env, ch) {
  const m = String(ch || '').match(/^(\d{13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/);
  if (!m || Number(m[1]) < Date.now()) return false;
  return sameText(m[3], await ownerSig(env, 'chal.' + m[1] + '.' + m[2]));
}
async function passkeyList(env) { try { const v = JSON.parse((await env.ATLAS_KV.get(PASSKEYS)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
// what the browser signed over: which ceremony, our challenge, and the page's own address
function clientData(b64, type, allowed) {
  let cd; try { cd = JSON.parse(new TextDecoder().decode(b64uDec(b64))); } catch { return null; }
  if (!cd || cd.type !== type || cd.crossOrigin === true || !allowed.includes(cd.origin)) return null;
  let challenge; try { challenge = new TextDecoder().decode(b64uDec(cd.challenge)); } catch { return null; }
  return { origin: cd.origin, challenge };
}
// an ECDSA signature arrives in DER; WebCrypto wants r and s side by side
function derToRaw(der) {
  if (der[0] !== 0x30) return null;
  let i = 2; if (der[1] & 0x80) i = 2 + (der[1] & 0x7f);
  const part = () => { if (der[i] !== 0x02) return null; const len = der[i + 1]; let v = der.slice(i + 2, i + 2 + len); i += 2 + len; while (v.length > 32 && v[0] === 0) v = v.slice(1); if (v.length > 32) return null; const out = new Uint8Array(32); out.set(v, 32 - v.length); return out; };
  const r = part(), s2 = r && part(); if (!r || !s2) return null;
  const raw = new Uint8Array(64); raw.set(r, 0); raw.set(s2, 32); return raw;
}
async function passkeyVerify(env, body, allowed) {
  const cd = clientData(body.clientData, 'webauthn.get', allowed);
  if (!cd || !(await passkeyChallengeOk(env, cd.challenge))) return false;
  const cred = (await passkeyList(env)).find((c) => c.id === String(body.id) && c.origin === cd.origin);
  if (!cred) return false;
  let authData, sig, cdBytes; try { authData = b64uDec(body.authData); sig = derToRaw(b64uDec(body.sig)); cdBytes = b64uDec(body.clientData); } catch { return false; }
  if (!sig || authData.length < 37) return false;
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(new URL(cd.origin).hostname)));
  for (let i = 0; i < 32; i++) if (authData[i] !== rpHash[i]) return false;
  if ((authData[32] & 0x05) !== 0x05) return false;   // the person was present and the device checked it was them
  const cdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', cdBytes)), signed = new Uint8Array(authData.length + 32);
  signed.set(authData, 0); signed.set(cdHash, authData.length);
  try {
    const key = await crypto.subtle.importKey('spki', b64uDec(cred.spki), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, signed);
  } catch { return false; }
}
const SECURITY = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  // Map tile servers (OpenStreetMap, Esri) refuse requests that carry no Referer, and 'same-origin' strips it from every cross-origin request.
  // This sends only our site's address (never the page path) and only over HTTPS.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff'
};
function safeNext(v) { v = String(v || '/'); return v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/login') ? v : '/'; }
const escHtml = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function loginPage(env, msg, next, status, byPerson) {
  const owner = escHtml(env.OWNER_NAME || 'Gordon');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#1c2127">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>Tripoli: Open Source</title>
<script src="/moved.js"></script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Newsreader:opsz,wght@6..72,600&display=swap">
<style>
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body { min-height: 100vh; display: grid; place-items: center; padding: 20px; color: #f6f7f9; font: 18px/1.5 "Atkinson Hyperlegible", system-ui, sans-serif;
  background: radial-gradient(1200px 700px at 30% 20%, #1d2c40 0%, transparent 60%), radial-gradient(900px 600px at 80% 90%, #2a1d33 0%, transparent 60%), #111418; }
.grid { position: fixed; inset: 0; background-image: linear-gradient(rgba(76,144,240,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(76,144,240,.07) 1px, transparent 1px); background-size: 48px 48px; pointer-events: none; }
form { position: relative; width: 100%; max-width: 400px; padding: 28px 24px; border-radius: 24px; background: rgba(26,32,40,.55);
  -webkit-backdrop-filter: blur(26px) saturate(1.8); backdrop-filter: blur(26px) saturate(1.8); border: 1px solid rgba(255,255,255,.22);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.4), 0 18px 50px rgba(0,0,0,.5); display: flex; flex-direction: column; gap: 14px; }
h1 { margin: 0; font: 600 1.8em/1.1 Newsreader, Georgia, serif; }
p { margin: 0; color: #abb3bf; }
label { font-weight: 700; }
input { width: 100%; min-height: 52px; padding: 0 14px; font: inherit; color: inherit; background: rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.26); border-radius: 14px; }
input:focus-visible, button:focus-visible { outline: 3px solid #fbb360; outline-offset: 2px; }
button { min-height: 52px; font: 700 1em inherit; font-family: inherit; color: #fff; background: rgba(76,144,240,.9); border: 1px solid rgba(190,215,255,.6); border-radius: 14px; cursor: pointer; box-shadow: inset 0 1px 0 rgba(255,255,255,.5); }
.msg { color: #ffb4b0; font-weight: 700; }
small { color: #abb3bf; }
</style></head>
<body><div class="grid" aria-hidden="true"></div>
<form method="post" action="/login">
  <h1>Tripoli: Open Source</h1>
  <p>Leveraging AI to Map Gaddafi’s Capital of Terror</p>
  ${msg ? `<p class="msg" role="alert">${escHtml(msg)}</p>` : ''}
  ${byPerson ? `<label for="email">Email address</label>
  <input id="email" name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
  <label for="code">Your code</label>
  <input id="code" name="code" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required>` : `<label for="code">AI Password Access</label>
  <input id="code" name="code" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required autofocus>`}
  <input type="hidden" name="next" value="${escHtml(safeNext(next))}">
  <button type="submit">${byPerson ? 'Sign in' : 'Unlock the AI guide'}</button>
  <small>${byPerson ? `Signing in switches on the AI guide and adding to the map. You only need to do it once on each device. ${owner} gives out the codes.` : `The password switches on the AI guide and adding to the map. You only need to enter it once on each device. Ask ${owner} if you don’t have it.`}</small>
  <small><strong>No password needed to view the map.</strong> Every place, document and timeline is open to everyone. <a href="/" style="color:inherit">Use AI later</a></small>
</form></body></html>`;
  return new Response(html, { status: status || 200, headers: { ...SECURITY, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function handleLogin(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return loginPage(env, '', url.searchParams.get('next'), 200, (await accountsGet(env)).length > 0);
  const ip = clientIp(request, env) || 'unknown';
  if ((await failCount(env, ip)) >= MAX_FAILS) return loginPage(env, 'Too many wrong tries. Wait 15 minutes, then try again.', '/', 429, (await accountsGet(env)).length > 0);
  let form; try { form = await request.formData(); } catch { form = new FormData(); }
  const next = safeNext(form.get('next'));
  const people = await accountsGet(env), exp = Date.now() + SESSION_DAYS * 86400000;
  let value;
  if (people.length) {
    const a = await accountCheck(people, form.get('email'), form.get('code'));
    if (!a) { await noteFail(env, ip); return loginPage(env, 'That email and code don’t match. Try again.', next, 401, true); }
    value = `v2.${exp}.${a.id}.${await signAccount(env, exp, a)}`;
  } else {
    if (!(await samePassword(form.get('code'), env.FAMILY_CODE))) { await noteFail(env, ip); return loginPage(env, 'That password isn’t right. Try again.', next, 401); }
    value = `v1.${exp}.${await signSession(env, exp)}`;
  }
  const cookie = `${COOKIE}=${value}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
  const hint = `${HINT}=1; Path=/; Max-Age=${SESSION_DAYS * 86400}; Secure; SameSite=Lax`;
  const h = new Headers({ ...SECURITY, Location: next, 'Cache-Control': 'no-store' });
  h.append('Set-Cookie', cookie); h.append('Set-Cookie', hint);
  return new Response(null, { status: 303, headers: h });
}

// Background map squares, kept at Cloudflare's data centre nearest each visitor so panning is quick.
// Only OpenStreetMap squares over Libya and its neighbours, zoom 0-19, so this is no open proxy.
// The Cache API works only on a custom domain; on workers.dev the page asks OpenStreetMap directly.
const TILE_RE = /^\/tile\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/;
const TILE_BOX = { w: 5, e: 30, s: 15, n: 38 };
function tileInBox(z, x, y) {
  const n = 2 ** z; if (x >= n || y >= n) return false; if (z < 5) return true;
  const lon = (v) => v / n * 360 - 180, lat = (v) => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI;
  return lon(x + 1) > TILE_BOX.w && lon(x) < TILE_BOX.e && lat(y) > TILE_BOX.s && lat(y + 1) < TILE_BOX.n;
}
async function serveTile(m, request, ctx) {
  const z = +m[1], x = +m[2], y = +m[3];
  if (z > 19 || !tileInBox(z, x, y)) return new Response('Not found', { status: 404, headers: SECURITY });
  const key = new Request('https://tile-cache.invalid/osm/' + z + '/' + x + '/' + y + '.png');
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const up = await fetch('https://tile.openstreetmap.org/' + z + '/' + x + '/' + y + '.png', {
    headers: { 'User-Agent': 'TripoliOpenSource/1.0 (+https://github.com/gelnagar/libya-project)', Referer: new URL(request.url).origin + '/' } });
  if (!up.ok) return new Response('Map square unavailable', { status: up.status === 404 ? 404 : 502, headers: SECURITY });
  const out = new Response(up.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' } });
  if (cache) later(ctx, cache.put(key, out.clone()));
  return out;
}

/* Search engines may read the public map at its own address (owner decision, 4 Dec 2026); crawlers that collect for AI
   training are asked to stay out, as this project itself stays out of sites that ask the same. robots.txt is a request,
   not a lock: Cloudflare's "Block AI bots" setting enforces it. Owner pages carry noindex in public/_headers. Every other
   address of this Worker (the workers.dev one) stays closed, so search engines see one copy of the site. */
const SITE_HOST = 'tripoli.gordonelnagar.dev';
const AI_CRAWLERS = ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Claude-Web', 'CCBot', 'Google-Extended', 'Applebot-Extended', 'PerplexityBot', 'Bytespider',
  'meta-externalagent', 'FacebookBot', 'Amazonbot', 'cohere-ai', 'cohere-training-data-crawler', 'Diffbot', 'ImagesiftBot', 'Omgilibot', 'Timpibot', 'AI2Bot', 'Ai2Bot-Dolma', 'YouBot', 'PanguBot'];
function robotsTxt(url) {
  if (url.hostname !== SITE_HOST) return 'User-agent: *\nDisallow: /\n';
  return AI_CRAWLERS.map((b) => 'User-agent: ' + b).join('\n') + '\nDisallow: /\n\n'
    + 'User-agent: *\nContent-Signal: search=yes, ai-train=no\nDisallow: /api\nDisallow: /login\nDisallow: /logout\nAllow: /\n\n'
    + 'Sitemap: https://' + SITE_HOST + '/sitemap.xml\n';
}

const ICONS = new Set(['/favicon.svg', '/favicon-32.png', '/favicon.ico', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png']);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const tm = request.method === 'GET' && TILE_RE.exec(path);
    if (tm) return serveTile(tm, request, ctx);
    if (env.RELAY_TO && (path === '/login' || path === '/logout' || path === '/api' || request.method === 'POST' || request.method === 'OPTIONS')) return relay(request, env, url);
    if (path !== '/api' && request.method !== 'POST' && request.method !== 'OPTIONS') later(ctx, countRequest(env, path === '/login' || path === '/logout' ? path.slice(1) : 'page'));

    if (path === '/robots.txt') return new Response(robotsTxt(url), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
    if (path === '/login') { if (request.method === 'POST') later(ctx, countRequest(env, 'login')); return handleLogin(request, env); }
    if (path === '/logout') {
      const h = new Headers({ ...SECURITY, Location: '/', 'Cache-Control': 'no-store' });
      h.append('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
      h.append('Set-Cookie', `${HINT}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
      return new Response(null, { status: 303, headers: h });
    }
    if (path === '/api' || request.method === 'POST' || request.method === 'OPTIONS') return api(request, env, url, ctx);

    // The map is public and read-only. Cloudflare normally serves its files before this Worker runs
    // (public/_headers adds the same security headers there); this only handles anything that reaches us.
    if (!env.ASSETS) return new Response('Site files are not connected', { status: 500 });
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
    out.headers.set('Cache-Control', /\/(vendor|data\/osm)\//.test(path) ? 'private, max-age=86400' : 'private, no-cache');
    return out;
  }
};

/* ---------- the claim model in the database ----------
   public/data/model.json (scripts/build-model-file.mjs, from archive/model) holds every subject, source and claim. The owner
   loads it from the admin board, a part at a time: each call writes one batch and is safe to repeat. When every part is in,
   the row counts are checked against the file and only then does meta('model') name the new version; older rows are deleted
   after that. Until a first load finishes, lookups answer { ready: false } and the page uses its own file instead. */
const MODEL_PART = 250;   // rows per call: one batch, far inside D1's per-request limits
const MODEL_TABLES = [['m_subject', 'subjects', 13], ['m_source', 'sources', 7], ['m_claim', 'claims', 13]];
async function modelFile(env, origin) {
  if (!env.ASSETS) throw new Error('Site files are not connected');
  const r = await env.ASSETS.fetch(new Request(origin + '/data/model.json'));
  if (!r.ok) throw new Error('The model file is missing from the site (' + r.status + ')');
  const f = await r.json();
  if (!f || !/^[0-9a-f]{16}$/.test(String(f.v)) || !Array.isArray(f.subjects) || !Array.isArray(f.sources) || !Array.isArray(f.claims)) throw new Error('The model file is not in the expected shape');
  return f;
}
async function modelStatus(db) {
  let cur = null; try { const m = await db.prepare("SELECT v FROM meta WHERE k = 'model'").first(); cur = m ? JSON.parse(m.v) : null; } catch {}
  return cur && cur.v ? cur : null;
}
async function ownerModel(env, q, origin) {
  const db = await statsDb(env); if (!db) return { error: 'The database is not connected' };
  const op = String((q && q.op) || 'status');
  if (op === 'status') return { loaded: await modelStatus(db) };
  if (op !== 'load') return { error: 'Unknown request' };
  let f; try { f = await modelFile(env, origin); } catch (e) { return { error: String(e.message || e) }; }
  if (q.v && q.v !== f.v) return { error: 'The model file changed while loading. Start again.', v: f.v };
  const rows = [];
  for (const [table, key, cols] of MODEL_TABLES) for (const r of f[key]) { if (!Array.isArray(r) || r.length !== cols - 1) return { error: 'A row in ' + key + ' is not in the expected shape' }; rows.push([table, cols, r]); }
  const parts = Math.ceil(rows.length / MODEL_PART), part = Math.max(0, Math.min(parts, parseInt(q.part, 10) || 0));
  if (part < parts) {
    const stmt = {}; for (const [table, , cols] of MODEL_TABLES) stmt[table] = db.prepare(`INSERT OR REPLACE INTO ${table} VALUES (${Array(cols).fill('?').join(', ')})`);
    await db.batch(rows.slice(part * MODEL_PART, (part + 1) * MODEL_PART).map(([table, , r]) => stmt[table].bind(f.v, ...r.map((x) => (x === undefined ? null : x)))));
    return { v: f.v, part: part + 1, parts, done: false };
  }
  // every part is in: count what the database holds for this version before anyone is pointed at it
  const got = {}; for (const [table, key] of MODEL_TABLES) got[key] = ((await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE v = ?`).bind(f.v).first()) || {}).n || 0;
  const want = { subjects: f.subjects.length, sources: f.sources.length, claims: f.claims.length };
  if (MODEL_TABLES.some(([, key]) => got[key] !== want[key])) return { error: 'The load is incomplete (' + MODEL_TABLES.map(([, k]) => k + ' ' + got[k] + ' of ' + want[k]).join(', ') + '). The version in use was not changed. Start again.', v: f.v };
  const loaded = { v: f.v, counts: want, at: Date.now() };
  await db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('model', ?)").bind(JSON.stringify(loaded)).run();
  await db.batch(MODEL_TABLES.map(([table]) => db.prepare(`DELETE FROM ${table} WHERE v <> ?`).bind(f.v)));
  return { v: f.v, part: parts, parts, done: true, loaded };
}
const claimHits = new Map();
/** Anyone may read: the claims resting on one source, or the claims about one subject, each with its source. Indexed lookups only. */
async function publicClaims(env, q, ip) {
  const now = Date.now(), seen = (claimHits.get(ip) || []).filter((x) => now - x < 60000);
  if (seen.length >= 40) return { status: 429, body: { error: 'Too many lookups. Wait a minute.' } };
  seen.push(now); claimHits.set(ip, seen); if (claimHits.size > 5000) claimHits.clear();
  const db = await statsDb(env).catch(() => null); if (!db) return { status: 200, body: { ready: false } };
  const cur = await modelStatus(db); if (!cur) return { status: 200, body: { ready: false } };
  q = q && typeof q === 'object' ? q : {};
  if (q.status) return { status: 200, body: { ready: true, v: cur.v, counts: cur.counts, at: cur.at } };
  const C = 'c.id, c.subject, c.field, c.source, c.cite, c.statement, c.date, c.level, c.passage, c.reliability, c.credibility, c.reviewed';
  if (q.source) {
    const r = await db.prepare(`SELECT ${C}, s.id AS sid, s.class, s.region, s.name, s.grp FROM m_claim c JOIN m_subject s ON s.v = c.v AND s.uid = c.subject WHERE c.v = ? AND c.source = ? ORDER BY s.name LIMIT 400`).bind(cur.v, clip(q.source, 40)).all();
    return { status: 200, body: { ready: true, v: cur.v, claims: r.results || [] } };
  }
  if (q.subject) {
    const r = await db.prepare(`SELECT ${C}, o.url, o.title, o.origin, o.fetched, o.archived FROM m_claim c LEFT JOIN m_source o ON o.v = c.v AND o.id = c.source WHERE c.v = ? AND c.subject = ? LIMIT 400`).bind(cur.v, clip(q.subject, 80)).all();
    return { status: 200, body: { ready: true, v: cur.v, claims: r.results || [] } };
  }
  return { status: 400, body: { error: 'Name a source or a subject.' } };
}

/* ---------- the AI and requests API ---------- */
async function api(request, env, url, ctx) {
  const allowed = [url.origin].concat((env.ALLOWED_ORIGINS || 'https://gelnagar.github.io').split(',').map((s) => s.trim()).filter(Boolean));
  const origin = request.headers.get('Origin') || '';
  if (origin && isRelay(request, env)) allowed.push(origin);   // the relay only forwards its own page's calls
  const cors = {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Family-Code, X-Owner-Code, X-Owner-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404, cors);
  if (origin && !allowed.includes(origin)) return json({ error: 'Not allowed' }, 403, cors);
  const viaSession = await sessionOk(request, env);
  if (!origin && !viaSession) return json({ error: 'Not allowed' }, 403, cors);

  if (Number(request.headers.get('Content-Length')) > 4500000) return json({ error: 'Too large' }, 413, cors);
  let body;
  try { const raw = await request.text(); if (raw.length > 4500000) return json({ error: 'Too large' }, 413, cors); body = JSON.parse(raw); } catch { return json({ error: 'Bad request' }, 400, cors); }
  body = body && typeof body === 'object' ? body : {};
  const REQ_KINDS = ['publicStats', 'claims', 'track', 'passkey', 'correction', 'review', 'approveReport', 'owner', 'agent', 'report', 'reportDelete', 'reports', 'mediaPut', 'mediaGet', 'request', 'status'];
  later(ctx, countRequest(env, 'api:' + (REQ_KINDS.find((k) => body[k]) || 'question')));

  /* ----- the public analytics page: aggregate counts, no sign-in ----- */
  if (body.publicStats) return json(await publicStats(env), 200, { ...cors, 'Cache-Control': 'public, max-age=300' });

  /* ----- the claim model: read-only lookups for anyone (no AI, no KV, no sign-in) ----- */
  if (body.claims) { const r = await publicClaims(env, body.claims, clientIp(request, env) || 'unknown'); return json(r.body, r.status, cors); }

  /* ----- visitor statistics: a small batch of events from the map (anyone; no AI, no KV) ----- */
  if (body.track) {
    const tip = clientIp(request, env) || 'unknown', tnow = Date.now();
    const seen = (trackHits.get(tip) || []).filter((x) => tnow - x < 60000);
    if (seen.length >= 20) return json({ ok: false }, 429, cors);
    seen.push(tnow); trackHits.set(tip, seen);
    if (trackHits.size > 5000) trackHits.clear();
    const evs = (Array.isArray(body.track) ? body.track : []).filter((e) => e && TRACK_KINDS.includes(e.k)).slice(0, 40);
    if (evs.length && env.STATS) {
      later(ctx, (async () => {
        const db = await statsDb(env); if (!db) return;
        const cf = request.cf || {}, vid = await visitorId(env, request), device = deviceOf(request.headers.get('User-Agent'));
        const ins = db.prepare('INSERT INTO events (ts, day, vid, kind, item, name, country, region, city, org, device, ref, lang, family) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        await db.batch(evs.map((e) => {
          const ts = tnow - Math.min(Math.max(parseInt(e.ago, 10) || 0, 0), 6 * 3600000);
          const ref = clip(e.ref, 200).replace(/^https?:\/\//, '').split('/')[0].slice(0, 100);
          return ins.bind(ts, dayOf(ts), vid, e.k, clip(e.id, 120), clip(e.name, 140), clip(cf.country, 4), clip(cf.region, 80), clip(cf.city, 80), clip(cf.asOrganization, 120), device, ref, clip(e.lang, 16), viaSession ? 1 : 0);
        }));
      })());
    }
    return json({ ok: true }, 200, cors);
  }

  /* ----- correction or removal request: anyone may send one; held for the owner, never shown to visitors ----- */
  if (body.correction) {
    const c = body.correction && typeof body.correction === 'object' ? body.correction : {};
    const kind = CORR_KINDS.includes(c.kind) ? c.kind : 'correction', text = clip(c.text, 4000).trim();
    if (text.length < 10) return json({ error: 'Please say what is wrong (at least a sentence).' }, 400, cors);
    const db = await statsDb(env).catch(() => null); if (!db) return json({ error: 'Requests cannot be received just now.' }, 503, cors);
    const who = await corrKey(env, clientIp(request, env) || 'unknown'), now = Date.now();
    const seen = await db.prepare('SELECT COUNT(*) AS n FROM corrections WHERE who = ? AND at > ?').bind(who, now - 86400000).first();
    if (seen && seen.n >= CORR_PER_DAY) return json({ error: 'Too many requests from here today. Please try again tomorrow.' }, 429, cors);
    const id = 'c' + now.toString(36) + Math.random().toString(36).slice(2, 7);
    await db.prepare('INSERT INTO corrections (id, at, kind, item, name, text, contact, who, done) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)')
      .bind(id, now, kind, clip(c.item, 120).replace(/[^\w:.-]/g, ''), clip(c.name, 200), text, clip(c.contact, 200).trim(), who).run();
    return json({ ok: true, id }, 200, cors);
  }

  /* ----- the owner's passkey: challenge, enrol (owner password), sign in, forget ----- */
  if (body.passkey) {
    const op = String(body.passkey.op || ''), ipk = clientIp(request, env) || 'unknown';
    if (!env.ATLAS_KV || !env.OWNER_CODE) return json({ error: 'Storage is not set up' }, 503, cors);
    if (op === 'challenge') { const list = await passkeyList(env); return json({ challenge: await passkeyChallenge(env), ids: list.filter((c) => !origin || c.origin === origin).map((c) => c.id) }, 200, cors); }
    if ((await failCount(env, ipk)) >= MAX_FAILS) return json({ error: 'Too many wrong tries. Wait 15 minutes.' }, 429, cors);
    if (op === 'login') {
      if (!(await passkeyVerify(env, body.passkey, allowed))) { await noteFail(env, ipk); return json({ error: 'This device was not recognised' }, 401, cors); }
      return json(await ownerToken(env), 200, cors);
    }
    if (!(await samePassword(request.headers.get('X-Owner-Code'), env.OWNER_CODE))) { await noteFail(env, ipk); return json({ error: 'Wrong owner password' }, 401, cors); }
    if (op === 'forget') { await env.ATLAS_KV.delete(PASSKEYS); return json({ ok: true }, 200, cors); }
    if (op === 'register') {
      const cd = clientData(body.passkey.clientData, 'webauthn.create', allowed), id = String(body.passkey.id || ''), spki = String(body.passkey.spki || '');
      if (!cd || !(await passkeyChallengeOk(env, cd.challenge))) return json({ error: 'The enrolment expired. Try again.' }, 400, cors);
      if (Number(body.passkey.alg) !== -7 || !/^[\w-]{16,400}$/.test(id) || !/^[\w-]{80,200}$/.test(spki)) return json({ error: 'This device offers a kind of key the site does not accept' }, 400, cors);
      try { await crypto.subtle.importKey('spki', b64uDec(spki), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); } catch { return json({ error: 'The key could not be read' }, 400, cors); }
      const list = (await passkeyList(env)).filter((c) => c.id !== id).slice(-(MAX_PASSKEYS - 1));
      list.push({ id, spki, origin: cd.origin, at: new Date().toISOString().slice(0, 10), label: clip(body.passkey.label, 60) });
      await env.ATLAS_KV.put(PASSKEYS, JSON.stringify(list));
      return json({ ok: true, devices: list.length, ...(await ownerToken(env)) }, 200, cors);
    }
    return json({ error: 'Bad request' }, 400, cors);
  }

  /* ----- owner: read and clear requests ----- */
  if (body.owner) {
    const ipo = clientIp(request, env) || 'unknown';
    if ((await failCount(env, ipo)) >= MAX_FAILS) return json({ error: 'Too many wrong passwords. Wait 15 minutes.' }, 429, cors);
    if (!(await isOwnerRequest(request, env))) { await noteFail(env, ipo); return json({ error: 'Wrong owner password' }, 401, cors); }
    if (!env.ATLAS_KV) return json({ error: 'Storage is not set up' }, 503, cors);
    if (body.stats) return json(await ownerStats(env, body), 200, cors);
    if (body.accounts) { const r = await ownerAccounts(env, body.accounts, new URL(request.url).origin); return json(r, r.error ? 400 : 200, cors); }
    if (body.review) return json(await ownerReview(env, body.review), 200, cors);
    if (body.model) { const r = await ownerModel(env, body.model, new URL(request.url).origin); return json(r, r.error ? 400 : 200, cors); }
    if (body.correctionDone) { const db = await statsDb(env); await db.prepare('UPDATE corrections SET done = ? WHERE id = ?').bind(body.reopen ? 0 : 1, String(body.correctionDone)).run(); return json({ ok: true }, 200, cors); }
    if (body.done) { await env.ATLAS_KV.delete(String(body.done)); return json({ ok: true }, 200, cors); }
    if (body.approveReport) { // release a held family report to visitors (or hold it again with hold: true)
      const reps = await reportsAll(env);
      const r = reps.find((x) => x.id === String(body.approveReport)); if (!r) return json({ error: 'Not found' }, 404, cors);
      if (body.hold) r.held = true; else delete r.held;
      await reportPut(env, r);
      return json({ ok: true, held: !!r.held }, 200, cors);
    }
    if (body.removeReport) {
      await reportDrop(env, String(body.removeReport));
      return json({ ok: true }, 200, cors);
    }
    const list = await env.ATLAS_KV.list({ prefix: 'req:', limit: 200 });
    const items = [];
    for (const k of list.keys) {
      const v = await env.ATLAS_KV.get(k.name);
      if (v) { try { items.push({ key: k.name, ...JSON.parse(v) }); } catch {} }
    }
    items.sort((a, b) => (b.at || 0) - (a.at || 0));
    let reports = []; try { reports = (await reportsAll(env)).map(({ tk, ...x }) => x).reverse(); } catch {}
    let corrections = []; try { const db = await statsDb(env); if (db) corrections = await correctionsList(db); } catch {}
    return json({ items, reports, corrections, credit: await creditInfo(env) }, 200, cors);
  }

  /* ----- who is calling: family (signed in, or the password in X-Family-Code) or the public ----- */
  let family = viaSession;
  if (!family && request.headers.get('X-Family-Code')) {
    const ip0 = clientIp(request, env) || 'unknown';
    if ((await failCount(env, ip0)) >= MAX_FAILS) return json({ error: 'Too many wrong passwords. Wait 15 minutes.' }, 429, cors);
    const given = String(request.headers.get('X-Family-Code')), people0 = await accountsGet(env), cut = given.search(/[\s:]/);
    // with people on the list the header carries "email code"; before that, the shared password
    const good = people0.length ? (cut > 0 && !!(await accountCheck(people0, given.slice(0, cut), given.slice(cut + 1)))) : await samePassword(given, env.FAMILY_CODE);
    if (!good) { await noteFail(env, ip0); return json({ error: 'Wrong family code' }, 401, cors); }
    family = true;
  }
  // The public may only read family reports and their media. Everything else (the AI, adding or removing
  // reports, uploads, research requests, credit status) needs family sign-in, so no visitor can spend AI credit.
  const publicRead = (body.reports && !body.report && !body.reportDelete) || body.mediaGet;
  if (!family && !publicRead) return json({ error: 'Family sign-in needed', signin: true }, 403, cors);

  const ip = clientIp(request, env) || 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= MAX_PER_MINUTE) return json({ error: 'Too many requests' }, 429, cors);
  recent.push(now);
  hits.set(ip, recent);

  if (body.status) return json({ credit: await creditInfo(env) }, 200, cors);

  /* ----- save a research request for the owner ----- */
  if (body.request) {
    if (!env.ATLAS_KV) return json({ error: 'Storage is not set up' }, 503, cors);
    const r = body.request;
    const item = { at: now, title: clip(r.title, 200), details: clip(r.details, 2000), name: clip(r.name, 80), context: clip(r.context, 1000) };
    if (!item.title && !item.details) return json({ error: 'Empty request' }, 400, cors);
    await env.ATLAS_KV.put('req:' + now + '-' + Math.random().toString(36).slice(2, 8), JSON.stringify(item));
    return json({ ok: true }, 200, cors);
  }

  /* ----- family media: a photo or a short voice note attached to a family report (stored in KV, max ~2.5 MB) ----- */
  if (body.mediaPut || body.mediaGet) {
    if (!env.ATLAS_KV) return json({ error: 'Storage is not set up' }, 503, cors);
    if (body.mediaPut) {
      const m = body.mediaPut, type = String(m.type || '');
      if (!/^(image\/(jpeg|png|webp)|audio\/(webm|ogg|mp4|mpeg|aac|x-m4a))(;.*)?$/.test(type)) return json({ error: 'Only photos and voice notes can be added.' }, 400, cors);
      const data = String(m.data || '');
      if (!data || data.length > 3500000) return json({ error: 'That file is too large. Keep voice notes under 3 minutes.' }, 400, cors);
      const id = now.toString(36) + Math.random().toString(36).slice(2, 9);
      await env.ATLAS_KV.put('media:' + id, data, { metadata: { type, at: now } });
      return json({ ok: true, id, type }, 200, cors);
    }
    const id = String(body.mediaGet || '').replace(/[^a-z0-9]/g, '').slice(0, 40);
    if (!family) {
      // the public only sees media attached to a report it can see (never a home)
      const reps = await reportsAll(env);
      if (!reps.some((x) => x.cat !== 'home' && !x.held && (x.media || []).some((m) => m.id === id))) return json({ error: 'Not found' }, 404, cors);
    }
    const v = await env.ATLAS_KV.getWithMetadata('media:' + id);
    if (!v || !v.value) return json({ error: 'Not found' }, 404, cors);
    return json({ data: v.value, type: (v.metadata && v.metadata.type) || 'application/octet-stream' }, 200, cors);
  }

  /* ----- family reports: places and notes added by family members ----- */
  if (body.reports || body.report || body.reportDelete) {
    if (!env.ATLAS_KV) return json({ error: 'Storage is not set up' }, 503, cors);
    const list = await reportsAll(env);
    const hash = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(t || ''))))].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (body.report) {
      const r = body.report;
      const CATS = ['military', 'checkpoint', 'prison', 'security', 'event', 'landmark', 'home', 'remember', 'other'];
      const lat = Number(r.lat), lon = Number(r.lon);
      const placed = Number.isFinite(lat) && Number.isFinite(lon) && lat > 30 && lat < 35 && lon > 10 && lon < 16;
      const item = { id: now.toString(36) + Math.random().toString(36).slice(2, 7), at: now,
        cat: CATS.includes(r.cat) ? r.cat : 'other', title: clip(r.title, 140), when: clip(r.when, 60), text: clip(r.text, 3000),
        how: ['saw', 'family', 'read', 'unsure'].includes(r.how) ? r.how : 'unsure', src: clip(r.src, 400), by: clip(r.by, 60),
        lat: placed ? Math.round(lat * 1e5) / 1e5 : null, lon: placed ? Math.round(lon * 1e5) / 1e5 : null,
        target: clip(r.target, 80), targetName: clip(r.targetName, 140),
        media: (Array.isArray(r.media) ? r.media : []).slice(0, 4).map((x) => ({ id: String(x && x.id || '').replace(/[^a-z0-9]/g, '').slice(0, 40), type: clip(x && x.type, 40) })).filter((x) => x.id) };
      if (!item.title || !item.text) return json({ error: 'Add a title and what you know.' }, 400, cors);
      if (!placed && !item.target) return json({ error: 'Pick a place on the map first.' }, 400, cors);
      const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      item.tk = await hash(token);
      item.held = true; // visitors see it only after the owner approves it (requests.html)
      await reportPut(env, item);
      later(ctx, alertNewReport(env, item, url.origin));
      const { tk, ...pub } = item;
      return json({ ok: true, report: pub, token }, 200, cors);
    }
    if (body.reportDelete) {
      const id = String(body.reportDelete.id || ''), t = await hash(body.reportDelete.token);
      const isOwner = await isOwnerRequest(request, env);
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) return json({ error: 'Not found' }, 404, cors);
      if (!isOwner && list[i].tk !== t) return json({ error: 'Only the person who added it can remove it.' }, 403, cors);
      for (const m of list[i].media || []) { try { await env.ATLAS_KV.delete('media:' + m.id); } catch {} }
      await reportDrop(env, id);
      return json({ ok: true }, 200, cors);
    }
    // family see everything; visitors see only approved, non-home reports, and never the name of who added them
    return json({ reports: list.filter((x) => family || (x.cat !== 'home' && !x.held)).map(({ tk, ...x }) => { if (!family) { delete x.by; delete x.src; } return x; }) }, 200, cors);
  }

  /* ----- everything below spends AI credit: stop at the daily ceiling ----- */
  const over = await overDailyLimit(env);
  if (over) return json({ error: 'The AI guide has reached its limit for today ($' + over.limit + '). It opens again after midnight UTC.', limit: true }, 429, cors);

  /* ----- chat guide: one step of the agent loop ----- */
  if (body.agent) {
    const owner = env.OWNER_NAME || 'Gordon';
    const msgs = cleanMessages(body.messages);
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({ error: 'Bad request' }, 400, cors);
    const system = [
      { type: 'text', text: agentSystem(owner, clip(body.catalog, 14000)), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'Map state when this step started: ' + clip(body.state, 3000) },
      ...(body.lang === 'ar' ? [{ type: 'text', text: 'The reader is using the Arabic interface: answer in Arabic.' }] : [])
    ];
    const r = await askClaude(env, { max_tokens: 1400, system, tools: TOOLS, messages: msgs }, true);
    if (r.error) {
      if (/credit balance/i.test(r.error)) return json({ error: 'Out of credit', credit: { tracked: true, remaining: 0, low: true, out: true } }, 402, cors);
      return json({ error: 'AI service error ' + r.status }, 502, cors);
    }
    await recordSpend(env, r.usage, 'chat');
    const content = [];
    for (const b of r.content) {
      if (b.type === 'text') { const last = content[content.length - 1]; if (last && last.type === 'text') last.text += b.text; else content.push({ type: 'text', text: b.text }); }
      else if (b.type === 'tool_use') content.push(b);
    }
    return json({ content, stop_reason: r.stop_reason, sources: r.sources, credit: await creditInfo(env) }, 200, cors);
  }

  /* ----- a question (and follow-ups) about a place, spot, area or document ----- */
  const question = clip(body.question || 'Why does this place matter?', 600);
  const place = clip(JSON.stringify(body.place || {}), 5000);
  const context = clip(body.context || '', 16000);
  const opening = (body.lang === 'ar' ? 'The reader is using the Arabic interface: answer in Arabic.\n\n' : '') + `Place on the map:\n${place}\n\nArchive notes for this place (from the map's own archive; cite by title when you use them):\n${context || '(none)'}`;
  const hist = Array.isArray(body.history) ? body.history.slice(-5) : [];
  const messages = [];
  hist.forEach((t, i) => {
    const q = clip(t && t.q, 600), a = clip(t && t.a, 3000);
    if (!q || !a) return;
    messages.push({ role: 'user', content: (messages.length ? '' : opening + '\n\nQuestion: ') + q });
    messages.push({ role: 'assistant', content: a });
  });
  messages.push({ role: 'user', content: (messages.length ? '' : opening + '\n\nQuestion: ') + question });
  const r = await askClaude(env, { max_tokens: 1400, system: [{ type: 'text', text: PLACE_SYSTEM, cache_control: { type: 'ephemeral' } }], messages }, body.search !== false);
  if (r.error) {
    if (/credit balance/i.test(r.error)) return json({ error: 'Out of credit', credit: { tracked: true, remaining: 0, low: true, out: true } }, 402, cors);
    return json({ error: 'AI service error ' + r.status }, 502, cors);
  }
  await recordSpend(env, r.usage, 'question');
  const raw = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
  const parts = splitFollowups(raw);
  return json({ text: parts.text, followups: parts.followups, sources: r.sources, credit: await creditInfo(env) }, 200, cors);
}
