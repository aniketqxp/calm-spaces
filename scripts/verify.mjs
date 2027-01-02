// Regression checks for ranking, provenance, API validation, and map/audio integrity.
// Run: node scripts/verify.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoUrl = (rel) => new URL(`../${rel}`, import.meta.url);
const load = (rel) => import(repoUrl(rel).href);

const { METRICS, evaluateFit, conditions, conditionSourceText, rankLocations } = await load('public/js/metrics.js');
const { parseMap } = await load('public/js/floorplan.js');
const reportsApi = await load('functions/api/reports.js');
const leaderboardApi = await load('functions/api/leaderboard.js');
const { COLORS, getPlayer } = await load('public/js/player.js');
const { createJoystick } = await load('public/js/joystick.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log(`PASS: ${name}`);
  passed++;
}

await test('evaluateFit handles exact, boundary, missing, and NaN cases', () => {
  const prefs = { noise: 1, crowd: 1, light: 2 };
  assert.equal(evaluateFit({ noise: 1, crowd: 1, light: 2 }, prefs).verdict, 'good');
  assert.equal(evaluateFit({ noise: 1.5, crowd: 1, light: 2 }, prefs).verdict, 'good');
  assert.equal(evaluateFit({ noise: 2, crowd: 1, light: 2 }, prefs).verdict, 'maybe');
  assert.equal(evaluateFit({ noise: 2.5, crowd: 1, light: 2 }, prefs).verdict, 'poor');
  assert.equal(evaluateFit({ noise: 1, crowd: null, light: 2 }, prefs).verdict, 'unknown');
  assert.equal(evaluateFit({ noise: 1, crowd: NaN, light: 2 }, prefs).verdict, 'unknown');
  assert.equal(evaluateFit({ noise: 1, crowd: 1, light: 2 }, null).verdict, 'unknown');
  assert.equal(evaluateFit({ noise: 1, crowd: 1, light: 2 }, { noise: 1, crowd: 1 }).verdict, 'unknown');
});

await test('conditions distinguishes full live, partial live, typical, and none', () => {
  const withProfile = { id: 'a', profile: { noise: 2, crowd: 2, light: 2 } };
  const noProfile = { id: 'b' };

  const none = conditions(withProfile, undefined);
  assert.equal(none.live, false);
  assert.equal(none.partial, false);
  assert.equal(none.count, 0);
  assert.equal(none.lastReportAt, null);
  assert.deepEqual(none.sources, { noise: 'typical', crowd: 'typical', light: 'typical' });

  const ts = 1_700_000_000_000;
  const partialWithProfile = conditions(withProfile, { count: 1, noise: 1, crowd: null, light: null, lastReportAt: ts });
  assert.equal(partialWithProfile.live, false);
  assert.equal(partialWithProfile.partial, true);
  assert.equal(partialWithProfile.noise, 1);
  assert.equal(partialWithProfile.crowd, 2);
  assert.equal(partialWithProfile.light, 2);
  assert.equal(partialWithProfile.count, 1);
  assert.equal(partialWithProfile.lastReportAt, ts);
  assert.deepEqual(partialWithProfile.sources, { noise: 'live', crowd: 'typical', light: 'typical' });

  const partialNoProfile = conditions(noProfile, { count: 2, noise: 1, crowd: 2, light: null, lastReportAt: ts });
  assert.equal(partialNoProfile.live, false);
  assert.equal(partialNoProfile.partial, true);
  assert.equal(partialNoProfile.light, null);
  assert.deepEqual(partialNoProfile.sources, { noise: 'live', crowd: 'live', light: 'none' });

  const full = conditions(withProfile, { count: 3, noise: 1, crowd: 1, light: 3, lastReportAt: ts });
  assert.equal(full.live, true);
  assert.equal(full.partial, false);
  assert.equal(full.count, 3);
  assert.deepEqual(full.sources, { noise: 'live', crowd: 'live', light: 'live' });

  const degenerate = conditions(withProfile, { count: 1, noise: null, crowd: null, light: null, lastReportAt: ts });
  assert.equal(degenerate.live, false);
  assert.equal(degenerate.partial, false);
  assert.equal(degenerate.count, 0);
  assert.equal(degenerate.lastReportAt, null);
});

await test('conditionSourceText formats all provenance states accurately', () => {
  const nowMs = 1_700_000_180_000;
  const ts = nowMs - 2 * 60_000;

  assert.equal(
    conditionSourceText({ live: false, partial: false, count: 0, sources: { noise: 'typical', crowd: 'typical', light: 'typical' } }),
    'Typical — no reports this hour'
  );
  assert.equal(
    conditionSourceText({ live: false, partial: false, count: 0, sources: {} }, { verbose: true }),
    'Typical for this space · no reports in the last hour'
  );
  assert.equal(
    conditionSourceText({ live: true, partial: false, count: 1, lastReportAt: ts, sources: { noise: 'live', crowd: 'live', light: 'live' } }),
    'Live · 1 report this hour'
  );
  assert.equal(
    conditionSourceText({ live: true, partial: false, count: 2, lastReportAt: ts, sources: { noise: 'live', crowd: 'live', light: 'live' } }, { verbose: true, timeMs: nowMs }),
    'Live · 2 reports · newest 2 min ago'
  );
  assert.equal(
    conditionSourceText({ live: false, partial: true, count: 1, lastReportAt: ts, sources: { noise: 'live', crowd: 'typical', light: 'typical' } }),
    'Live: Noise · rest typical · 1 report'
  );
  assert.equal(
    conditionSourceText({ live: false, partial: true, count: 2, lastReportAt: nowMs - 10_000, sources: { noise: 'live', crowd: 'live', light: 'typical' } }, { verbose: true, timeMs: nowMs }),
    'Live: Noise, Crowd · rest typical · 2 reports · newest just now'
  );
  assert.equal(
    conditionSourceText({ live: false, partial: true, count: 1, lastReportAt: ts, sources: { noise: 'live', crowd: 'none', light: 'none' } }),
    'Live: Noise · rest no data · 1 report'
  );
  assert.equal(
    conditionSourceText({ live: false, partial: true, count: 1, lastReportAt: ts, sources: { noise: 'live', crowd: 'typical', light: 'none' } }),
    'Live: Noise · rest typical/no data · 1 report'
  );
});

await test('rankLocations never lets unknown conditions outrank known matches', () => {
  const prefs = { noise: 1, crowd: 1, light: 2 };
  const locs = [
    { id: 'unknown-1', name: 'Unknown 1' },
    { id: 'poor', name: 'Poor', profile: { noise: 3, crowd: 3, light: 3 } },
    { id: 'unknown-2', name: 'Unknown 2' },
    { id: 'maybe', name: 'Maybe', profile: { noise: 2, crowd: 1, light: 2 } },
    { id: 'good-05', name: 'Good 0.5', profile: { noise: 1.5, crowd: 1, light: 2 } },
    { id: 'good-0', name: 'Good 0', profile: { noise: 1, crowd: 1, light: 2 } },
    { id: 'partial-unknown', name: 'Partial Unknown' },
  ];
  const summaries = {
    'partial-unknown': { count: 1, noise: 1, crowd: null, light: null, lastReportAt: Date.now() },
  };
  const ranked = rankLocations(locs, summaries, prefs);
  assert.deepEqual(
    ranked.map((r) => r.location.id),
    ['good-0', 'good-05', 'maybe', 'poor', 'unknown-1', 'unknown-2', 'partial-unknown']
  );
  assert.deepEqual(
    ranked.map((r) => r.fit.verdict),
    ['good', 'good', 'maybe', 'poor', 'unknown', 'unknown', 'unknown']
  );
});

await test('rankLocations preserves input order without prefs and handles missing summaries', () => {
  const locs = [
    { id: 'z', profile: { noise: 3, crowd: 3, light: 3 } },
    { id: 'a', profile: { noise: 1, crowd: 1, light: 2 } },
  ];
  const ranked = rankLocations(locs, undefined, null);
  assert.deepEqual(ranked.map((r) => r.location.id), ['z', 'a']);
  assert.deepEqual(ranked.map((r) => r.fit.verdict), ['none', 'none']);
});

await test('rankLocations breaks worst-gap ties by total gap then input order', () => {
  const prefs = { noise: 1, crowd: 1, light: 2 };
  const locs = [
    { id: 'tie-high-total', profile: { noise: 2, crowd: 2, light: 3 } },
    { id: 'tie-low-total', profile: { noise: 2, crowd: 1, light: 2 } },
    { id: 'exact-tie-1', profile: { noise: 1, crowd: 1, light: 2 } },
    { id: 'exact-tie-2', profile: { noise: 1, crowd: 1, light: 2 } },
  ];
  const ranked = rankLocations(locs, {}, prefs);
  assert.deepEqual(
    ranked.map((r) => r.location.id),
    ['exact-tie-1', 'exact-tie-2', 'tie-low-total', 'tie-high-total']
  );
});

await test('reports API recovers from transient ensureSchema failure and rejects non-string arrays', async () => {
  let failOnce = true;
  const mockDb = {
    prepare(sql) {
      return {
        sql,
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
        async first() {
          return { count: 0, noise: null, crowd: null, light: null, lastReportAt: null };
        },
        async all() {
          return { results: [] };
        },
      };
    },
    async batch(stmts) {
      if (failOnce) {
        failOnce = false;
        throw new Error('transient D1 error');
      }
      return stmts.map(() => ({ results: [] }));
    },
  };

  await assert.rejects(() => reportsApi.ensureSchema(mockDb), /transient D1 error/);
  await reportsApi.ensureSchema(mockDb);

  const badLocReq = new Request('http://localhost/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      locationId: ['b214'],
      player: { id: 'abc-123', name: 'MistyOtter42', color: '#3d6fe0' },
      noise: 1,
    }),
  });
  const badLocRes = await reportsApi.onRequestPost({ request: badLocReq, env: { DB: mockDb } });
  assert.equal(badLocRes.status, 400);
  assert.deepEqual(await badLocRes.json(), { error: 'invalid location' });

  const badPlayerReq = new Request('http://localhost/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      locationId: 'b214',
      player: { id: ['abc-123'], name: 'MistyOtter42', color: '#3d6fe0' },
      noise: 1,
    }),
  });
  const badPlayerRes = await reportsApi.onRequestPost({ request: badPlayerReq, env: { DB: mockDb } });
  assert.equal(badPlayerRes.status, 400);
  assert.deepEqual(await badPlayerRes.json(), { error: 'invalid player' });
});

await test('locations.json maps, profiles, routes, and voice clips are valid', () => {
  const config = JSON.parse(fs.readFileSync(repoUrl('public/config/locations.json'), 'utf8'));
  assert.ok(config.locations.length > 0);
  assert.ok(fs.existsSync(fileURLToPath(repoUrl('public/audio/off.mp3'))));

  for (const loc of config.locations) {
    for (const m of METRICS) {
      assert.ok(loc.profile[m.key] >= 1 && loc.profile[m.key] <= 3, `${loc.id}.${m.key} out of range`);
    }
    const width = loc.map[0].length;
    for (const row of loc.map) assert.equal(row.length, width, `${loc.id} non-rectangular map`);
    const plan = parseMap(loc.map);
    assert.ok(plan.route.length >= 2, `${loc.id} needs >= 2 waypoints`);
    for (let i = 0; i < plan.route.length - 1; i++) {
      const [r1, c1] = plan.route[i];
      const [r2, c2] = plan.route[i + 1];
      assert.ok(r1 === r2 || c1 === c2, `${loc.id} leg ${i} not orthogonal`);
      assert.ok(!(r1 === r2 && c1 === c2), `${loc.id} leg ${i} zero length`);
      const dr = Math.sign(r2 - r1);
      const dc = Math.sign(c2 - c1);
      let r = r1, c = c1;
      while (r !== r2 || c !== c2) {
        assert.ok('.rR'.includes(plan.floor[r][c]), `${loc.id} blocked at ${r},${c}`);
        r += dr;
        c += dc;
      }
      assert.ok('.rR'.includes(plan.floor[r2][c2]), `${loc.id} blocked at end ${r2},${c2}`);
    }
    assert.ok(fs.existsSync(fileURLToPath(repoUrl(`public/audio/arrive-${loc.id}.mp3`))), `missing arrive clip for ${loc.id}`);
    for (const d of [5, 10, 15, 20, 25, 30]) {
      assert.ok(fs.existsSync(fileURLToPath(repoUrl(`public/audio/ahead-${d}-${loc.id}.mp3`))), `missing ahead-${d}-${loc.id}.mp3`);
    }
  }
  for (const kind of ['left', 'right', 'straight']) {
    for (const d of [5, 10, 15, 20, 25, 30]) {
      assert.ok(fs.existsSync(fileURLToPath(repoUrl(`public/audio/${kind}-${d}.mp3`))), `missing ${kind}-${d}.mp3`);
    }
  }
});

await test('player identity generator aligns with backend regexes', () => {
  const idRe = /^[a-z0-9-]{1,64}$/;
  const nameRe = /^[A-Za-z0-9]{3,24}$/;
  const colorRe = /^#[0-9a-f]{6}$/i;
  for (const color of COLORS) assert.match(color, colorRe);
  const p = getPlayer();
  assert.match(p.id, idRe);
  assert.match(p.name, nameRe);
  assert.match(p.color, colorRe);
});

await test('reports and leaderboard work end-to-end with SQLite (node:sqlite if available)', async () => {
  let sqlite;
  try {
    sqlite = await import('node:sqlite');
  } catch {
    console.log('SKIP-SUB: node:sqlite unavailable in this Node version');
    return;
  }
  const db = new sqlite.DatabaseSync(':memory:');
  const d1 = {
    prepare(sql) {
      return {
        sql,
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
        async first() {
          return db.prepare(this.sql).get(...this.args) ?? null;
        },
        async all() {
          return { results: db.prepare(this.sql).all(...this.args) };
        },
      };
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) {
        const stmt = db.prepare(s.sql);
        if (/^\s*SELECT/i.test(s.sql)) out.push({ results: stmt.all(...s.args) });
        else {
          stmt.run(...s.args);
          out.push({ results: [] });
        }
      }
      return out;
    },
  };

  // Fresh import so ensureSchema creates tables on this in-memory database.
  const freshReports = await import(`${repoUrl('functions/api/reports.js').href}?t=${Date.now()}`);
  await freshReports.ensureSchema(d1);

  const postPartial = await freshReports.onRequestPost({
    request: new Request('http://localhost/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        locationId: 'b214',
        player: { id: 'player-one', name: 'MistyOtter42', color: '#3d6fe0' },
        noise: 1,
      }),
    }),
    env: { DB: d1 },
  });
  assert.equal(postPartial.status, 201);
  const partialBody = await postPartial.json();
  assert.equal(partialBody.earned, 10);
  assert.equal(partialBody.points, 10);
  assert.equal(partialBody.summary.count, 1);
  assert.equal(partialBody.summary.noise, 1);
  assert.equal(partialBody.summary.crowd, null);
  assert.equal(partialBody.summary.light, null);

  const b214 = { id: 'b214', profile: { noise: 1.5, crowd: 1.5, light: 2 } };
  const c = conditions(b214, partialBody.summary);
  assert.equal(c.live, false);
  assert.equal(c.partial, true);
  assert.deepEqual(c.sources, { noise: 'live', crowd: 'typical', light: 'typical' });

  const postRest = await freshReports.onRequestPost({
    request: new Request('http://localhost/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        locationId: 'b214',
        player: { id: 'player-two', name: 'CozyFox88', color: '#1f9a68' },
        crowd: 2,
        light: 3,
      }),
    }),
    env: { DB: d1 },
  });
  assert.equal(postRest.status, 201);
  const restBody = await postRest.json();
  assert.equal(restBody.earned, 20);
  const cFull = conditions(b214, restBody.summary);
  assert.equal(cFull.live, true);
  assert.equal(cFull.partial, false);
  assert.deepEqual(cFull.sources, { noise: 'live', crowd: 'live', light: 'live' });

  const lbRes = await leaderboardApi.onRequestGet({
    request: new Request('http://localhost/api/leaderboard?player=player-one'),
    env: { DB: d1 },
  });
  assert.equal(lbRes.status, 200);
  const lb = await lbRes.json();
  assert.equal(lb.top.length, 2);
  assert.equal(lb.top[0].name, 'CozyFox88');
  assert.equal(lb.top[0].points, 20);
  assert.equal(lb.top[0].you, false);
  assert.equal('id' in lb.top[0], false);
  assert.equal(lb.top[1].name, 'MistyOtter42');
  assert.equal(lb.top[1].you, true);
  assert.deepEqual(lb.you, { rank: 2, points: 10 });

  db.close();
});

function fakeJoystickDom({ baseWidth = 128, knobWidth = 56, rect = { left: 0, top: 0, width: 128, height: 128 }, captureThrows = false } = {}) {
  const listeners = new Map();
  const classes = new Set();
  const captured = new Set();
  const base = {
    clientWidth: baseWidth,
    getBoundingClientRect: () => rect,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
    },
    setPointerCapture(id) {
      if (captureThrows) throw new Error('capture failed');
      captured.add(id);
    },
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture(id) {
      if (!captured.delete(id)) return;
      base.dispatch('lostpointercapture', { pointerId: id });
    },
    listenerCount: (type) => listeners.get(type)?.size ?? 0,
  };
  const knob = { clientWidth: knobWidth, style: { transform: '' } };
  return { base, knob, classes, captured };
}

await test('createJoystick enforces single-pointer ownership and handles pointerId 0', () => {
  const { base, knob, classes } = fakeJoystickDom();
  const stick = createJoystick(base, knob);

  // Secondary mouse button must be ignored.
  base.dispatch('pointerdown', { pointerId: 9, pointerType: 'mouse', button: 2, clientX: 114, clientY: 64 });
  assert.equal(stick.active, false);
  assert.equal(base.classList.contains('active'), false);

  // Active pointerId 0 (falsy) owns the joystick and moves full right.
  base.dispatch('pointerdown', { pointerId: 0, pointerType: 'touch', clientX: 114, clientY: 64 });
  assert.equal(stick.active, true);
  assert.equal(base.classList.contains('active'), true);
  assert.ok(Math.abs(stick.x - 1) < 1e-6);
  assert.equal(stick.y, 0);
  const firstTransform = knob.style.transform;

  // Second pointer must not steal ownership or reset pointer 0.
  base.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 14, clientY: 114 });
  base.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 14, clientY: 14 });
  base.dispatch('pointerup', { pointerId: 2, pointerType: 'touch' });
  base.dispatch('pointercancel', { pointerId: 2, pointerType: 'touch' });
  base.dispatch('lostpointercapture', { pointerId: 2, pointerType: 'touch' });
  assert.equal(stick.active, true);
  assert.ok(Math.abs(stick.x - 1) < 1e-6);
  assert.equal(knob.style.transform, firstTransform);

  // Active pointer ending resets state.
  base.dispatch('pointerup', { pointerId: 0, pointerType: 'touch' });
  assert.equal(stick.active, false);
  assert.equal(stick.x, 0);
  assert.equal(stick.y, 0);
  assert.equal(knob.style.transform, '');
  assert.equal(base.classList.contains('active'), false);
  stick.destroy();
});

await test('createJoystick fails closed on capture failure/unavailable and handles lostpointercapture + destroy', () => {
  const failing = fakeJoystickDom({ captureThrows: true });
  const s1 = createJoystick(failing.base, failing.knob);
  failing.base.dispatch('pointerdown', { pointerId: 1, clientX: 64, clientY: 14 });
  assert.equal(s1.active, false);
  assert.equal(s1.x, 0);
  assert.equal(s1.y, 0);
  assert.equal(failing.knob.style.transform, '');
  assert.equal(failing.base.classList.contains('active'), false);
  failing.base.dispatch('pointermove', { pointerId: 1, clientX: 114, clientY: 64 });
  assert.equal(s1.active, false);
  assert.equal(s1.x, 0);
  assert.equal(s1.y, 0);
  s1.destroy();

  const noCapture = fakeJoystickDom();
  delete noCapture.base.setPointerCapture;
  const sNoCap = createJoystick(noCapture.base, noCapture.knob);
  noCapture.base.dispatch('pointerdown', { pointerId: 1, clientX: 114, clientY: 64 });
  assert.equal(sNoCap.active, false);
  assert.equal(sNoCap.x, 0);
  assert.equal(sNoCap.y, 0);
  assert.equal(noCapture.base.classList.contains('active'), false);
  sNoCap.destroy();

  const normal = fakeJoystickDom();
  const s2 = createJoystick(normal.base, normal.knob);
  normal.base.dispatch('pointerdown', { pointerId: 3, clientX: 114, clientY: 64 });
  assert.equal(s2.active, true);
  assert.equal(normal.captured.has(3), true);
  normal.base.dispatch('lostpointercapture', { pointerId: 3 });
  assert.equal(s2.active, false);
  assert.equal(s2.x, 0);
  assert.equal(s2.y, 0);
  assert.equal(normal.knob.style.transform, '');
  assert.equal(normal.base.classList.contains('active'), false);

  normal.base.dispatch('pointerdown', { pointerId: 5, clientX: 114, clientY: 64 });
  assert.equal(normal.captured.has(5), true);
  s2.destroy();
  assert.equal(s2.active, false);
  assert.equal(normal.captured.has(5), false);
  assert.equal(normal.base.listenerCount('pointerdown'), 0);
  assert.equal(normal.base.listenerCount('lostpointercapture'), 0);
  normal.base.dispatch('pointerdown', { pointerId: 4, clientX: 114, clientY: 64 });
  assert.equal(s2.active, false);
});

await test('createJoystick guards finite radius, deadzone, non-finite events, and clamping', () => {
  for (const cfg of [
    { baseWidth: 0, knobWidth: 56 },
    { baseWidth: 20, knobWidth: 60 },
    { baseWidth: NaN, knobWidth: 56 },
    { baseWidth: 128, knobWidth: 56, rect: { left: NaN, top: 0, width: 128, height: 128 } },
  ]) {
    const { base, knob } = fakeJoystickDom(cfg);
    const stick = createJoystick(base, knob);
    base.dispatch('pointerdown', { pointerId: 1, clientX: 100, clientY: 20 });
    assert.equal(Number.isFinite(stick.x), true);
    assert.equal(Number.isFinite(stick.y), true);
    assert.equal(stick.x, 0);
    assert.equal(stick.y, 0);
    assert.equal(knob.style.transform, '');
    stick.destroy();
  }

  const { base, knob } = fakeJoystickDom();
  const stick = createJoystick(base, knob);
  // Center & inside deadzone produce exact 0 (not NaN or -0).
  base.dispatch('pointerdown', { pointerId: 1, clientX: 64, clientY: 64 });
  assert.equal(Object.is(stick.x, 0), true);
  assert.equal(Object.is(stick.y, 0), true);
  base.dispatch('pointermove', { pointerId: 1, clientX: 68, clientY: 64 });
  assert.equal(Object.is(stick.x, 0), true);
  assert.equal(Object.is(stick.y, 0), true);

  // Far diagonal clamps vector magnitude to 1.
  base.dispatch('pointermove', { pointerId: 1, clientX: 500, clientY: -500 });
  assert.ok(Math.abs(Math.hypot(stick.x, stick.y) - 1) < 1e-6);
  assert.ok(stick.x > 0 && stick.y > 0);

  // Non-finite pointer coords reset output safely.
  base.dispatch('pointermove', { pointerId: 1, clientX: Infinity, clientY: NaN });
  assert.equal(stick.x, 0);
  assert.equal(stick.y, 0);
  assert.equal(knob.style.transform, '');
  stick.destroy();
});

console.log(`\nALL ${passed} TESTS PASSED`);
