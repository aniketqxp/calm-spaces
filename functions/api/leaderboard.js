// GET /api/leaderboard?player=<id>  -> { top: [{name, color, points}], you: {rank, points} | null }
import { ensureSchema, json } from './reports.js';

const TOP = 10;
const ID_RE = /^[a-z0-9-]{1,64}$/;

export async function onRequestGet({ request, env }) {
  const playerId = new URL(request.url).searchParams.get('player') ?? '';
  await ensureSchema(env.DB);
  const { results: top } = await env.DB
    .prepare('SELECT id, name, color, points FROM players WHERE points > 0 ORDER BY points DESC, updated_at ASC LIMIT ?')
    .bind(TOP)
    .all();

  let you = null;
  if (ID_RE.test(playerId)) {
    const me = await env.DB.prepare('SELECT points, updated_at FROM players WHERE id = ?').bind(playerId).first();
    if (me) {
      const { ahead } = await env.DB
        .prepare('SELECT COUNT(*) AS ahead FROM players WHERE points > ? OR (points = ? AND updated_at < ?)')
        .bind(me.points, me.points, me.updated_at)
        .first();
      you = { rank: ahead + 1, points: me.points };
    }
  }
  // Player ids act as a bearer token for points, so only "is this you" leaves the server.
  return json({
    top: top.map(({ id, name, color, points }) => ({ name, color, points, you: id === playerId })),
    you,
  });
}
