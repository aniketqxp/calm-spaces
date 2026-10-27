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
  if (!summary || METRICS.some((m) => summary[m.key] == null)) return { verdict: 'unknown', parts: [] };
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
export function conditions(location, summary) {
  const live = summary?.count > 0;
  const out = { live, count: live ? summary.count : 0, lastReportAt: live ? summary.lastReportAt : null };
  for (const m of METRICS) out[m.key] = (live ? summary[m.key] : null) ?? location.profile?.[m.key] ?? null;
  return out;
}

// Rank spaces for someone: best fit first (smallest worst-case gap, then total gap).
export function rankLocations(locations, summaries, prefs) {
  return locations
    .map((location) => {
      const now = conditions(location, summaries[location.id]);
      const fit = prefs ? evaluateFit(now, prefs) : { verdict: 'none', parts: [] };
      const gaps = fit.parts.map((p) => Math.abs(p.diff));
      return { location, now, fit, worst: gaps.length ? Math.max(...gaps) : 0, total: gaps.reduce((a, b) => a + b, 0) };
    })
    .sort((a, b) => a.worst - b.worst || a.total - b.total);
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
