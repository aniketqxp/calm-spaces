// All DOM work on the navigation page: direction banner, the collapsible space
// forecast, and the preference, survey and fit sheets.
import { METRICS, POINTS_PER_METRIC, levelWord, evaluateFit, loadPrefs, conditions, conditionSourceText } from './metrics.js';
import { ICONS } from './icons.js';
import { mascot } from './mascot.js';
import { createVoice } from './voice.js';
import { $, el, icon, meter, metricPicker, mountPrefs, safeGet, safeSet, toast } from './controls.js';

const REPORT_COOLDOWN_MS = 15 * 60 * 1000;
const FORECAST_OPEN_KEY = 'calmspaces.forecastOpen';
const VERDICT = {
  none: 'Set preferences',
  unknown: 'No data yet',
  good: 'Good fit',
  maybe: 'Could work',
  poor: 'Not a fit now',
};
const VERDICT_ICON = { none: 'sliders', unknown: 'clock', good: 'check', maybe: 'question', poor: 'warn' };
const VERDICT_LONG = {
  none: 'Pick what suits you and I’ll tell you how this space matches.',
  unknown: 'No one has reported on this space in the last hour, so I can’t tell yet.',
  good: 'Good fit for you right now',
  maybe: 'Could work for you',
  poor: 'Probably not a good fit right now',
};
const MOOD = { none: 'happy', unknown: 'neutral', good: 'happy', maybe: 'neutral', poor: 'sad' };

export function createUI({ location, player, onToggleGuide, onSubmitReport, onDialogOpen }) {
  let summary = null;
  let prefs = loadPrefs();
  const lastReportKey = `calmspaces.lastReport.${location.id}`;
  const now = () => conditions(location, summary);

  $('loc-toggle-name').textContent = location.name;
  document.title = `${location.name} · SpaceSense`;
  $('loc-pin').innerHTML = ICONS.pin;
  $('loc-caret').innerHTML = ICONS.caret;
  $('home-link').innerHTML = ICONS.back;
  $('report-clock').innerHTML = ICONS.clock;
  $('survey-eyebrow-icon').innerHTML = ICONS.rate;
  $('prefs-btn').innerHTML = ICONS.sliders;
  $('rate-btn').innerHTML = ICONS.rate;
  const voice = createVoice($('voice-btn'), location.id);

  // ----- collapsible forecast -----
  // Collapsed it's one line (name + fit), so the 3D view stays clear; the live
  // banner above it keeps announcing directions either way.
  const toggle = $('loc-toggle');
  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    $('forecast-body').hidden = !open;
    $('forecast').classList.toggle('open', open);
  };
  const savedOpen = safeGet(FORECAST_OPEN_KEY);
  setOpen(savedOpen === null ? matchMedia('(min-width: 760px)').matches : savedOpen === '1');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setOpen(open);
    safeSet(FORECAST_OPEN_KEY, open ? '1' : '0');
  });

  // ----- direction banner -----
  let lastBanner = '';
  function setDirections(dir) {
    const { kind, title, sub, remaining } = dir;
    const key = kind + title + sub;
    if (key !== lastBanner) {
      lastBanner = key;
      $('banner').dataset.kind = kind;
      $('banner-icon').innerHTML = ICONS[kind];
      $('banner-title').textContent = title;
      $('banner-sub').textContent = sub;
    }
    voice.update(dir);
    const meta = [location.building, remaining > 0 ? `${Math.round(remaining)} m away` : 'You’re here']
      .filter(Boolean)
      .join(' · ');
    if ($('loc-meta').textContent !== meta) $('loc-meta').textContent = meta;
  }

  // ----- GO button -----
  $('go-btn').addEventListener('click', onToggleGuide);
  function setGuiding(on) {
    $('go-btn').innerHTML = `${ICONS[on ? 'stop' : 'walk']}<span>${on ? 'STOP' : 'GO'}</span>`;
    $('go-btn').setAttribute('aria-pressed', String(on));
    $('go-btn').setAttribute('aria-label', on ? 'Stop guiding' : 'Guide me there');
  }

  // ----- space forecast tiles -----
  function renderConditions() {
    const c = now();
    const sourceWord = { live: 'live', typical: 'typical', none: 'no data' };
    $('tiles').replaceChildren(
      ...METRICS.map((m) => {
        const has = c[m.key] != null;
        const src = sourceWord[c.sources?.[m.key]] ?? 'no data';
        const word = has ? levelWord(m, c[m.key]) : '—';
        const level = has ? Math.min(3, Math.max(1, Math.round(c[m.key]))) : '';
        const tile = el(
          'div',
          { className: `tile m-${m.key}` },
          icon(has ? `${m.key}${level}` : m.key, 'tile-icon'),
          el('strong', { textContent: word }),
          meter(has ? c[m.key] : 0),
          el('small', { textContent: m.label })
        );
        if (!has) tile.dataset.empty = '';
        tile.setAttribute('aria-label', `${m.label}: ${has ? `${word}, ${c[m.key].toFixed(1)} of 3 (${src})` : 'no data'}`);
        return tile;
      })
    );
    $('report-meta').textContent = conditionSourceText(c, { verbose: true });
  }

  // ----- fit -----
  const fitNow = () => (prefs ? evaluateFit(now(), prefs) : { verdict: 'none', parts: [] });
  function fitCard(node, fit) {
    node.dataset.verdict = fit.verdict;
    node.innerHTML = mascot(MOOD[fit.verdict], player.color);
    const message =
      fit.verdict === 'unknown' && now().partial
        ? 'Only some conditions have been reported in the last hour, so I can’t tell yet.'
        : VERDICT_LONG[fit.verdict];
    node.append(
      el(
        'div',
        {},
        el('p', { className: 'verdict', textContent: message }),
        ...(fit.parts.length
          ? [el('ul', {}, ...fit.parts.map((p) => el('li', {}, el('strong', { textContent: `${p.metric.label}: ` }), p.note)))]
          : [])
      )
    );
  }
  function renderFit() {
    const fit = fitNow();
    $('fit-pill').dataset.verdict = fit.verdict;
    $('fit-pill').innerHTML = `${ICONS[VERDICT_ICON[fit.verdict]]}<span>${VERDICT[fit.verdict]}</span>`;
    $('fit-pill').querySelector('svg').classList.add('icon');
    $('fit-pill').setAttribute('aria-label', `${VERDICT[fit.verdict]}. Open preferences`);
    fitCard($('fit-detail'), fit);
    if ($('fit-sheet').open) fitCard($('fit-result'), fit);
  }

  // ----- sheets -----
  const openSheet = (dialog) => {
    if (dialog.open) return;
    onDialogOpen?.();
    dialog.showModal();
  };

  const prefsSheet = $('prefs-sheet');
  const prefsForm = mountPrefs((p) => {
    prefs = p;
    renderFit();
  });
  let afterPrefs = null; // set when the sheet is part of the post-report flow
  function openPrefs({ intro } = {}) {
    $('prefs-title').textContent = intro ? 'Now, what suits you?' : 'Your preferences';
    $('prefs-sub').textContent = intro
      ? 'Set what helps you focus and I’ll tell you if this space is a fit.'
      : 'Tell us what helps you focus. Saved on this device only.';
    openSheet(prefsSheet);
  }
  $('prefs-btn').addEventListener('click', () => openPrefs());
  $('fit-pill').addEventListener('click', () => openPrefs());
  $('prefs-done').addEventListener('click', () => {
    prefsForm.commit();
    prefsSheet.close();
  });
  prefsSheet.addEventListener('close', () => {
    const next = afterPrefs;
    afterPrefs = null;
    next?.();
  });

  const fitSheet = $('fit-sheet');
  function showFit() {
    $('fit-sheet-title').textContent = location.name;
    openSheet(fitSheet);
    fitCard($('fit-result'), fitNow());
  }
  $('fit-done').addEventListener('click', () => fitSheet.close());

  // ----- survey sheet -----
  // Every metric is optional and worth points on its own, so a quick partial report still counts.
  const survey = $('survey');
  const form = $('survey-form');
  const submit = form.querySelector('[type="submit"]');
  $('survey-title').textContent = `How is ${location.name} right now?`;
  const picked = () => METRICS.filter((m) => new FormData(form).get(m.key));
  const renderSubmit = () => {
    const n = picked().length;
    submit.textContent = n ? `Share · +${n * POINTS_PER_METRIC} pts` : 'Share';
  };
  $('survey-fields').replaceChildren(...METRICS.map((m) => metricPicker(m, { name: m.key, onChange: renderSubmit })));

  function openSurvey() {
    form.reset();
    renderSubmit();
    $('survey-error').textContent = '';
    openSheet(survey);
  }
  $('rate-btn').addEventListener('click', openSurvey);
  $('survey-cancel').addEventListener('click', () => survey.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const values = Object.fromEntries(picked().map((m) => [m.key, Number(data.get(m.key))]));
    if (!Object.keys(values).length) {
      $('survey-error').textContent = 'Pick at least one — each one earns points.';
      return;
    }
    submit.disabled = true;
    try {
      const { earned, points } = await onSubmitReport(values);
      safeSet(lastReportKey, String(Date.now()));
      survey.close();
      toast(`+${earned} points — ${points} total. Thanks!`, 'star');
      // Then: preferences if this is their first time, and the verdict for this space.
      if (prefs) showFit();
      else {
        afterPrefs = showFit;
        openPrefs({ intro: true });
      }
    } catch (err) {
      $('survey-error').textContent = `Couldn’t send that: ${err.message}. Try again?`;
    } finally {
      submit.disabled = false;
    }
  });

  function setArrived(on) {
    $('rate-btn').hidden = !on;
    if (!on) return;
    const last = Number(safeGet(lastReportKey)) || 0;
    if (Date.now() - last > REPORT_COOLDOWN_MS) openSurvey();
  }

  function setSummary(s) {
    summary = s;
    renderConditions();
    renderFit();
  }

  setGuiding(false);
  renderConditions();
  renderFit();
  return { setDirections, setGuiding, setArrived, setSummary };
}
