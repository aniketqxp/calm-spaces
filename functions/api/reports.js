// GET  /api/reports?location=b214  -> averages over the last hour
// POST /api/reports {locationId, noise, crowd, light}  (each 1-3)

const WINDOW_MS = 60 * 60 * 1000;
const METRICS = ['noise', 'crowd', 'light'];
const ID_RE = /^[a-z0-9-]{1,64}$/;

// Create the table on first use so a fresh D1 database needs no migration step.
let ready;
function ensureSchema(db) {
  ready ??= db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_id TEXT NOT NULL,
      noise INTEGER NOT NULL,
      crowd INTEGER NOT NULL,
      light INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_reports_loc_time ON reports (location_id, created_at)'),
  ]);
  return ready;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

async function summarize(db, locationId) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count, AVG(noise) AS noise, AVG(crowd) AS crowd,
              AVG(light) AS light, MAX(created_at) AS lastReportAt
       FROM reports WHERE location_id = ? AND created_at > ?`
    )
    .bind(locationId, Date.now() - WINDOW_MS)
    .first();
  return { locationId, windowMinutes: WINDOW_MS / 60000, ...row };
}

export async function onRequestGet({ request, env }) {
  const locationId = new URL(request.url).searchParams.get('location') ?? '';
  if (!ID_RE.test(locationId)) return json({ error: 'invalid location' }, 400);
  await ensureSchema(env.DB);
  return json(await summarize(env.DB, locationId));
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  const { locationId } = body ?? {};
  if (!ID_RE.test(locationId ?? '')) return json({ error: 'invalid location' }, 400);
  for (const k of METRICS) {
    if (!Number.isInteger(body[k]) || body[k] < 1 || body[k] > 3) {
      return json({ error: `${k} must be an integer 1-3` }, 400);
    }
  }

  await ensureSchema(env.DB);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO reports (location_id, noise, crowd, light, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(locationId, body.noise, body.crowd, body.light, now),
    // Expired rows are never read again; prune so the table stays small.
    env.DB.prepare('DELETE FROM reports WHERE created_at <= ?').bind(now - WINDOW_MS),
  ]);
  return json(await summarize(env.DB, locationId), 201);
}
