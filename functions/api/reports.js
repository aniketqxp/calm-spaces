// GET  /api/reports?location=b214  -> averages over the last hour for one space
// GET  /api/reports                 -> { summaries: { <locationId>: summary } } for every space with reports
// POST /api/reports {locationId, player: {id, name, color}, noise?, crowd?, light?}
//      Each metric is optional (1-3); at least one is required. Every metric logged
//      earns the player POINTS_PER_METRIC towards the contributor leaderboard.

const WINDOW_MS = 60 * 60 * 1000;
const POINTS_PER_METRIC = 10;
const METRICS = ['noise', 'crowd', 'light'];
const ID_RE = /^[a-z0-9-]{1,64}$/;
const NAME_RE = /^[A-Za-z0-9]{3,24}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

// Create the tables on first use so a fresh D1 database needs no migration step.
// Logs expire with the one-hour window; player point totals are kept.
let ready;
export function ensureSchema(db) {
  ready ??= db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      noise INTEGER,
      crowd INTEGER,
      light INTEGER,
      created_at INTEGER NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_logs_loc_time ON logs (location_id, created_at)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_players_points ON players (points DESC)'),
  ]).catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

// AVG skips NULLs, so a metric nobody logged comes back null rather than 0.
const SUMMARY_COLUMNS = `COUNT(*) AS count, AVG(noise) AS noise, AVG(crowd) AS crowd,
  AVG(light) AS light, MAX(created_at) AS lastReportAt`;

async function summarize(db, locationId) {
  const row = await db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM logs WHERE location_id = ? AND created_at > ?`)
    .bind(locationId, Date.now() - WINDOW_MS)
    .first();
  return { locationId, windowMinutes: WINDOW_MS / 60000, ...row };
}

export async function onRequestGet({ request, env }) {
  const locationId = new URL(request.url).searchParams.get('location');
  await ensureSchema(env.DB);
  if (locationId === null) {
    const { results } = await env.DB
      .prepare(`SELECT location_id AS locationId, ${SUMMARY_COLUMNS} FROM logs WHERE created_at > ? GROUP BY location_id`)
      .bind(Date.now() - WINDOW_MS)
      .all();
    return json({ summaries: Object.fromEntries(results.map((s) => [s.locationId, s])) });
  }
  if (!ID_RE.test(locationId)) return json({ error: 'invalid location' }, 400);
  return json(await summarize(env.DB, locationId));
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  const { locationId, player } = body ?? {};
  if (typeof locationId !== 'string' || !ID_RE.test(locationId)) return json({ error: 'invalid location' }, 400);
  if (
    typeof player?.id !== 'string' ||
    typeof player?.name !== 'string' ||
    typeof player?.color !== 'string' ||
    !ID_RE.test(player.id) ||
    !NAME_RE.test(player.name) ||
    !COLOR_RE.test(player.color)
  ) {
    return json({ error: 'invalid player' }, 400);
  }
  const values = {};
  for (const k of METRICS) {
    if (body[k] == null) continue;
    if (!Number.isInteger(body[k]) || body[k] < 1 || body[k] > 3) {
      return json({ error: `${k} must be an integer 1-3` }, 400);
    }
    values[k] = body[k];
  }
  const logged = Object.keys(values).length;
  if (!logged) return json({ error: 'log at least one of noise, crowd or light' }, 400);
  const earned = logged * POINTS_PER_METRIC;

  await ensureSchema(env.DB);
  const now = Date.now();
  const [, , total] = await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO logs (location_id, player_id, noise, crowd, light, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(locationId, player.id, values.noise ?? null, values.crowd ?? null, values.light ?? null, now),
    env.DB.prepare(
      `INSERT INTO players (id, name, color, points, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET points = points + excluded.points, name = excluded.name,
         color = excluded.color, updated_at = excluded.updated_at`
    ).bind(player.id, player.name, player.color, earned, now),
    env.DB.prepare('SELECT points FROM players WHERE id = ?').bind(player.id),
    // Expired logs are never read again; prune so the table stays small.
    env.DB.prepare('DELETE FROM logs WHERE created_at <= ?').bind(now - WINDOW_MS),
  ]);
  return json(
    { summary: await summarize(env.DB, locationId), earned, points: total.results[0]?.points ?? earned },
    201
  );
}
