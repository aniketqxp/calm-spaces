// Standalone private exhibit for SpaceSense (read-only; zero live API writes).
// Reuses the real metrics, floor-plan, icon, and mascot modules plus locations.json.
import { METRICS, LEVELS, PREF_STEP, levelWord, prefWord, rankLocations, conditionSourceText } from '../public/js/metrics.js';
import { CELL, parseMap, planSVG } from '../public/js/floorplan.js';
import { ICONS } from '../public/js/icons.js';
import { mascot } from '../public/js/mascot.js';

const LOGO = `<svg viewBox="0 0 64 80" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
  <path d="M15 44A23 23 0 1 1 49 44"/><circle cx="32" cy="29" r="6" fill="currentColor" stroke="none"/><path d="M20 56l12 13 12-13"/>
</svg>`;

const BADGE = {
  good: 'Good fit!',
  maybe: 'Could work',
  poor: 'Not a fit now',
  unknown: 'No data yet',
  none: 'Set preferences',
};
const VERDICT_LONG = {
  good: 'Good fit for you right now',
  maybe: 'Could work for you',
  poor: 'Probably not a good fit right now',
  unknown: 'No data for at least one metric, so this space sorts last.',
};
const MOOD = { good: 'happy', maybe: 'neutral', poor: 'sad', unknown: 'neutral', none: 'happy' };
const SOURCE_WORD = { live: 'live', typical: 'typical', none: 'no data' };

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const icon = (name, className = 'icon') => el('span', { className, innerHTML: ICONS[name] });

function meter(value) {
  return el(
    'span',
    { className: 'meter', ariaHidden: 'true' },
    ...Array.from({ length: LEVELS }, (_, i) => {
      const seg = el('span', { className: 'meter-seg' });
      seg.style.setProperty('--fill', `${Math.round(Math.min(1, Math.max(0, value - i)) * 100)}%`);
      return seg;
    })
  );
}

const config = await fetch('../public/config/locations.json').then((r) => r.json());
const baseLocations = config.locations;
const plans = Object.fromEntries(baseLocations.map((l) => [l.id, parseMap(l.map)]));

// Clearly illustrative missing-profile room used only in the unknown-handling scenario.
const ILLUSTRATIVE_UNKNOWN_ROOM = {
  id: 'illustrative-unknown',
  name: 'Archive Alcove (illustrative)',
  building: 'Illustrative edge case · no profile',
  blurb: 'Included solely to demonstrate e0dc251 unknown-condition ranking.',
  arrivalRadius: 2.5,
  profile: {},
};

const now = Date.now();
const SCENARIOS = [
  {
    id: 'baseline',
    label: 'Baseline (typical)',
    note: 'No reports in the last hour. Every space falls back to its typical profile from public/config/locations.json.',
    includeUnknown: false,
    summaries: {},
  },
  {
    id: 'partial',
    label: 'Partial live report',
    note: 'Illustrative sample: Study Room B214 has a single Noise-only report (Quiet). Crowd and Brightness stay typical — provenance shows "Live: Noise · rest typical · 1 report" instead of marking all conditions live.',
    includeUnknown: false,
    summaries: {
      b214: { count: 1, noise: 1, crowd: null, light: null, lastReportAt: now - 2 * 60_000 },
    },
  },
  {
    id: 'full',
    label: 'Full live reports',
    note: 'Illustrative sample: 3-metric live reports flip The Marquee unusually quiet and Focus Pods unusually loud/busy to show live re-ranking against your sliders.',
    includeUnknown: false,
    summaries: {
      marquee: { count: 3, noise: 1, crowd: 1, light: 2, lastReportAt: now - 60_000 },
      pods: { count: 2, noise: 3, crowd: 3, light: 3, lastReportAt: now - 4 * 60_000 },
      sunroom: { count: 2, noise: 1.5, crowd: 1.5, light: 3, lastReportAt: now - 5 * 60_000 },
    },
  },
  {
    id: 'unknown',
    label: 'Unknown edge case',
    note: 'Illustrative edge case: Archive Alcove has no profile and no report (verdict: No data yet). Under e0dc251 it always sorts after Good, Could work, and Not a fit matches.',
    includeUnknown: true,
    summaries: {
      b214: { count: 1, noise: 1, crowd: null, light: null, lastReportAt: now - 2 * 60_000 },
    },
  },
];

let prefs = Object.fromEntries(METRICS.map((m) => [m.key, m.defaultPref]));
let scenarioId = 'partial';
let selectedId = 'b214';

$('ex-logo').innerHTML = LOGO;

// ---------- Preference sliders ----------
$('ex-prefs').replaceChildren(
  ...METRICS.map((m) => {
    const id = `ex-pref-${m.key}`;
    const output = el('output', { className: 'pref-word', htmlFor: id, textContent: prefWord(m, prefs[m.key]) });
    const input = el('input', {
      type: 'range',
      className: 'pref-range',
      id,
      min: 1,
      max: LEVELS,
      step: PREF_STEP,
      value: prefs[m.key],
    });
    input.setAttribute('aria-valuetext', prefWord(m, prefs[m.key]));
    input.addEventListener('input', () => {
      const value = Number(input.value);
      prefs = { ...prefs, [m.key]: value };
      const word = prefWord(m, value);
      output.textContent = word;
      input.setAttribute('aria-valuetext', word);
      render();
    });
    return el(
      'div',
      { className: `metric-row m-${m.key}` },
      el('label', { className: 'metric-label', htmlFor: id }, icon(m.key, 'tile-icon'), m.label, output),
      el('div', { className: 'slider-row' }, icon(`${m.key}1`), input, icon(`${m.key}3`))
    );
  })
);

// ---------- Scenario selector ----------
function renderScenarios() {
  $('ex-scenarios').replaceChildren(
    ...SCENARIOS.map((s) => {
      const btn = el('button', {
        type: 'button',
        className: 'ex-scenario-btn',
        textContent: s.label,
      });
      btn.dataset.scenario = s.id;
      btn.setAttribute('aria-pressed', String(s.id === scenarioId));
      btn.addEventListener('click', () => {
        scenarioId = s.id;
        if (s.id === 'unknown' && selectedId !== ILLUSTRATIVE_UNKNOWN_ROOM.id) {
          selectedId = ILLUSTRATIVE_UNKNOWN_ROOM.id;
        }
        render();
      });
      return btn;
    })
  );
  const active = SCENARIOS.find((s) => s.id === scenarioId);
  $('ex-scenario-note').textContent = active.note;
}

// ---------- Chips ----------
function chips(cond) {
  return el(
    'span',
    { className: 'chips' },
    ...METRICS.map((m) => {
      const has = cond[m.key] != null;
      const src = SOURCE_WORD[cond.sources?.[m.key]] ?? 'no data';
      const level = has ? Math.min(3, Math.max(1, Math.round(cond[m.key]))) : 0;
      return el(
        'span',
        { className: `chip m-${m.key}`, title: `${m.label} (${src})` },
        icon(has ? `${m.key}${level}` : m.key),
        el('span', { className: 'visually-hidden', textContent: `${m.label}: ` }),
        has ? levelWord(m, cond[m.key]) : '—',
        el('span', { className: 'visually-hidden', textContent: ` (${src})` }),
        meter(has ? cond[m.key] : 0)
      );
    })
  );
}

// ---------- Route leg derivation (mirrors main.js orthogonal turn math) ----------
function routeSteps(plan, arrivalRadius) {
  if (!plan?.route || plan.route.length < 2) {
    return ['No floor plan available for this illustrative edge-case room.'];
  }
  const steps = [];
  const pts = plan.route.map(([r, c]) => ({ x: (c + 0.5) * CELL, z: (r + 0.5) * CELL }));
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dist = Math.round(Math.hypot(b.x - a.x, b.z - a.z));
    if (i === 0) {
      steps.push(`Start at S and walk straight for ${dist} m`);
    } else {
      const prev = pts[i - 1];
      const ax = a.x - prev.x;
      const az = a.z - prev.z;
      const bx = b.x - a.x;
      const bz = b.z - a.z;
      const cross = ax * bz - az * bx;
      const turn = Math.abs(cross) < 0.3 ? 'Continue straight' : cross > 0 ? 'Turn right' : 'Turn left';
      steps.push(`${turn} and walk ${dist} m`);
    }
  }
  steps.push(`Arrive at G (within ${arrivalRadius} m radius)`);
  return steps;
}

// ---------- Main render ----------
function render() {
  renderScenarios();
  const active = SCENARIOS.find((s) => s.id === scenarioId);
  const locations = active.includeUnknown ? [...baseLocations, ILLUSTRATIVE_UNKNOWN_ROOM] : baseLocations;
  const ranked = rankLocations(locations, active.summaries, prefs);

  if (!ranked.some((r) => r.location.id === selectedId)) {
    selectedId = ranked[0].location.id;
  }

  $('ex-rank-count').textContent = `${ranked.length} spaces · illustrative`;

  $('ex-ranked').replaceChildren(
    ...ranked.map(({ location, now: cond, fit }, idx) => {
      const badge = el('span', { className: 'badge', textContent: BADGE[fit.verdict] });
      badge.dataset.verdict = fit.verdict;
      const thumb = plans[location.id]
        ? el('span', { className: 'thumb', innerHTML: planSVG(plans[location.id]) })
        : el('span', { className: 'thumb', innerHTML: '' });

      const btn = el(
        'button',
        { type: 'button', className: 'card ex-card-btn' },
        thumb,
        el(
          'span',
          { className: 'card-body' },
          el('span', { className: 'ex-card-top' }, el('span', { className: 'ex-rank-num', textContent: `#${idx + 1}` }), badge),
          el('strong', { className: 'card-name', textContent: location.name }),
          el('span', { className: 'card-meta' }, icon('pin'), location.building),
          chips(cond),
          el('span', { className: 'card-source', textContent: conditionSourceText(cond) })
        )
      );
      btn.dataset.id = location.id;
      btn.setAttribute('aria-pressed', String(location.id === selectedId));
      btn.addEventListener('click', () => {
        selectedId = location.id;
        render();
      });
      return el('li', {}, btn);
    })
  );

  const selected = ranked.find((r) => r.location.id === selectedId) ?? ranked[0];
  const { location, now: cond, fit } = selected;
  const plan = plans[location.id];

  $('ex-guide-name').textContent = location.name;
  $('ex-guide-meta').textContent = `${location.building} · ${conditionSourceText(cond, { verbose: true })}`;
  $('ex-guide-badge').textContent = BADGE[fit.verdict];
  $('ex-guide-badge').dataset.verdict = fit.verdict;

  if (plan) {
    $('ex-guide-plan').innerHTML = planSVG(plan);
  } else {
    $('ex-guide-plan').replaceChildren(
      el('div', {
        className: 'ex-plan-empty',
        textContent: 'No map or profile configured for this illustrative unknown-data test case.',
      })
    );
  }

  const fitNode = $('ex-guide-fit');
  fitNode.dataset.verdict = fit.verdict;
  fitNode.innerHTML = mascot(MOOD[fit.verdict], '#3d6fe0');
  const fitMsg =
    fit.verdict === 'unknown' && cond.partial
      ? 'Only some conditions have been reported in the last hour, so I can’t tell yet.'
      : VERDICT_LONG[fit.verdict];
  fitNode.append(
    el(
      'div',
      {},
      el('p', { className: 'verdict', textContent: fitMsg }),
      ...(fit.parts.length
        ? [el('ul', {}, ...fit.parts.map((p) => el('li', {}, el('strong', { textContent: `${p.metric.label}: ` }), p.note)))]
        : [])
    )
  );

  $('ex-guide-steps').replaceChildren(
    ...routeSteps(plan, location.arrivalRadius).map((text) => el('li', { textContent: text }))
  );
}

render();
