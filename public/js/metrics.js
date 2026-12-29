// The three crowdsourced variables, their 1-3 wording, and preference matching.
// Reports are a quick 3-way pick; preferences are relative, so they get a finer
// 5-step slider in half levels on the same 1-3 scale (prefLevels).

export const METRICS = [
  {
    key: 'noise',
    label: 'Noise',
    levels: ['Quiet', 'Some buzz', 'Loud'],
    prefLevels: ['Quiet', 'Low buzz', 'Some buzz', 'Lively', 'Loud'],
    more: 'louder',
    less: 'quieter',
    defaultPref: 1,
  },
  {
    key: 'crowd',
    label: 'Crowd',
    levels: ['Empty', 'Some people', 'Busy'],
    prefLevels: ['Empty', 'A few people', 'Some people', 'Fairly busy', 'Busy'],
    more: 'busier',
    less: 'emptier',
    defaultPref: 1,
  },
  {
    key: 'light',
    label: 'Brightness',
    levels: ['Dim', 'Moderate', 'Bright'],
    prefLevels: ['Dim', 'Soft', 'Moderate', 'Well lit', 'Bright'],
    more: 'brighter',
    less: 'dimmer',
    defaultPref: 2,
  },
];

export const LEVELS = 3;
export const PREF_STEP = 0.5;
export const POINTS_PER_METRIC = 10; // must match functions/api/reports.js

export const levelWord = (metric, value) =>
  metric.levels[Math.min(LEVELS - 1, Math.max(0, Math.round(value) - 1))];

export const prefWord = (metric, value) =>
  metric.prefLevels[Math.min(metric.prefLevels.length - 1, Math.max(0, Math.round((value - 1) / PREF_STEP)))];

// Preferences are a target level, not a maximum: someone who studies best with a
// few people around (body doubling) should hear that an empty room is "emptier
// than you like", not that it's perfect. Reports are averaged, so a room sitting
// between two levels counts as matching either.
export function evaluateFit(summary, prefs) {
  if (!summary || !prefs || METRICS.some((m) => !Number.isFinite(summary[m.key]) || !Number.isFinite(prefs[m.key]))) {
    return { verdict: 'unknown', parts: [] };
  }
  const parts = METRICS.map((m) => {
    const diff = summary[m.key] - prefs[m.key];
    const note = Math.abs(diff) <= 0.5 ? 'about right' : `${diff > 0 ? m.more : m.less} than you like`;
    return { metric: m, diff, note };
  });
  const worst = Math.max(...parts.map((p) => Math.abs(p.diff)));
  const verdict = worst <= 0.5 ? 'good' : worst < 1.5 ? 'maybe' : 'poor';
  return { verdict, parts };
}

// What a space is like now: the live average where anyone reported in the last
// hour, otherwise that metric's typical level from the location's profile.
// `live` is true only when every metric has a live report; `partial` is true
// when only a subset does, and `sources` tracks each metric individually.
export function conditions(location, summary) {
  const hasReports = summary?.count > 0;
  const sources = {};
  const out = { live: false, partial: false, sources, count: 0, lastReportAt: null };
  let liveCount = 0;
  for (const m of METRICS) {
    const liveVal = hasReports ? summary[m.key] : null;
    if (liveVal != null && Number.isFinite(liveVal)) {
      sources[m.key] = 'live';
      out[m.key] = liveVal;
      liveCount++;
    } else if (location.profile?.[m.key] != null && Number.isFinite(location.profile[m.key])) {
      sources[m.key] = 'typical';
      out[m.key] = location.profile[m.key];
    } else {
      sources[m.key] = 'none';
      out[m.key] = null;
    }
  }
  out.live = liveCount === METRICS.length;
  out.partial = liveCount > 0 && liveCount < METRICS.length;
  out.count = liveCount > 0 ? summary.count : 0;
  out.lastReportAt = liveCount > 0 ? summary.lastReportAt : null;
  return out;
}

// Short provenance line shared by the home cards and the forecast panel.
export function conditionSourceText(now, { verbose = false, timeMs = Date.now() } = {}) {
  const reportWord = `report${now.count === 1 ? '' : 's'}`;
  if (!now.live && !now.partial) {
    return verbose
      ? 'Typical for this space · no reports in the last hour'
      : 'Typical — no reports this hour';
  }
  const age = (() => {
    if (!verbose || now.lastReportAt == null) return '';
    const mins = Math.round((timeMs - now.lastReportAt) / 60000);
    return ` · newest ${mins < 1 ? 'just now' : `${mins} min ago`}`;
  })();
  if (now.live) {
    return verbose
      ? `Live · ${now.count} ${reportWord}${age}`
      : `Live · ${now.count} ${reportWord} this hour`;
  }
  const liveNames = METRICS.filter((m) => now.sources?.[m.key] === 'live').map((m) => m.label);
  const restStates = METRICS.filter((m) => now.sources?.[m.key] !== 'live').map((m) => now.sources?.[m.key]);
  const rest = restStates.every((s) => s === 'typical')
    ? 'rest typical'
    : restStates.every((s) => s === 'none')
      ? 'rest no data'
      : 'rest typical/no data';
  return verbose
    ? `Live: ${liveNames.join(', ')} · ${rest} · ${now.count} ${reportWord}${age}`
    : `Live: ${liveNames.join(', ')} · ${rest} · ${now.count} ${reportWord}`;
}

// Rank spaces for someone: best fit first (smallest worst-case gap, then total gap).
// Unknown conditions always sort after known matches, and ties preserve input order.
export function rankLocations(locations, summaries, prefs) {
  return locations
    .map((location) => {
      const now = conditions(location, summaries?.[location.id]);
      const fit = prefs ? evaluateFit(now, prefs) : { verdict: 'none', parts: [] };
      const gaps = fit.parts.map((p) => Math.abs(p.diff));
      const scored = gaps.length > 0;
      return {
        location,
        now,
        fit,
        worst: scored ? Math.max(...gaps) : Infinity,
        total: scored ? gaps.reduce((a, b) => a + b, 0) : Infinity,
      };
    })
    .sort((a, b) => {
      const unknownDiff = (a.fit.verdict === 'unknown' ? 1 : 0) - (b.fit.verdict === 'unknown' ? 1 : 0);
      if (unknownDiff) return unknownDiff;
      if (a.worst !== b.worst) return a.worst - b.worst;
      if (a.total !== b.total) return a.total - b.total;
      return 0;
    });
}

const PREFS_KEY = 'calmspaces.prefs';

export function loadPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY));
    // Prefs saved under the old 1-5 scale would be out of range now.
    if (prefs && METRICS.some((m) => !(prefs[m.key] >= 1 && prefs[m.key] <= LEVELS))) return null;
    return prefs;
  } catch {
    return null;
  }
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode etc. — preferences just won't survive a reload.
  }
}
