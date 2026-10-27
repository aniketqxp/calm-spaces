// All DOM work: direction banner, space forecast card, preference and survey sheets.
import { METRICS, LEVELS, PREF_STEP, levelWord, prefWord, evaluateFit, loadPrefs, savePrefs } from './metrics.js';
import { ICONS } from './icons.js';
import { mascot } from './mascot.js';
import { createVoice } from './voice.js';

const REPORT_COOLDOWN_MS = 15 * 60 * 1000;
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

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const icon = (name, className = 'icon') => el('span', { className, innerHTML: ICONS[name] });

// Survey: one fieldset per metric with a 3-way icon picker — quick to tap on arrival.
function metricPicker(m, { name, value, required, onChange }) {
  return el(
    'fieldset',
    { className: `metric-row m-${m.key}` },
    el('legend', {}, el('span', { className: 'metric-label' }, icon(m.key, 'tile-icon'), m.label)),
    el(
      'div',
      { className: 'choices' },
      ...m.levels.map((word, i) => {
        const input = el('input', { type: 'radio', name, value: i + 1, required, checked: value === i + 1 });
        if (onChange) input.addEventListener('change', onChange);
        return el('label', {}, input, el('span', { className: 'icon', innerHTML: ICONS[`${m.key}${i + 1}`] }), word);
      })
    )
  );
}

// Preferences: what suits you is relative, so it's a finer 5-step slider between
// the quiet / empty / dim end and the loud / busy / bright end.
function prefSlider(m, value, onChange) {
  const id = `pref-${m.key}`;
  const output = el('output', { className: 'pref-word', htmlFor: id, textContent: prefWord(m, value) });
  const input = el('input', { type: 'range', className: 'pref-range', id, min: 1, max: LEVELS, step: PREF_STEP, value });
  input.setAttribute('aria-valuetext', prefWord(m, value));
  input.addEventListener('input', () => {
    const word = prefWord(m, input.value);
    output.textContent = word;
    input.setAttribute('aria-valuetext', word);
    onChange();
  });
  return el(
    'div',
    { className: `metric-row m-${m.key}` },
    el('label', { className: 'metric-label', htmlFor: id }, icon(m.key, 'tile-icon'), m.label, output),
    el('div', { className: 'slider-row' }, icon(`${m.key}1`), input, icon(`${m.key}3`))
  );
}

export function createUI({ location, onToggleGuide, onSubmitReport, onDialogOpen }) {
  let summary = null;
  let prefs = loadPrefs();
  const lastReportKey = `calmspaces.lastReport.${location.id}`;

  $('loc-name').textContent = location.name;
  document.title = `${location.name} · atmo`;
  $('loc-pin').innerHTML = ICONS.pin;
  $('report-clock').innerHTML = ICONS.clock;
  $('survey-eyebrow-icon').innerHTML = ICONS.rate;
  $('prefs-btn').innerHTML = ICONS.sliders;
  $('rate-btn').innerHTML = ICONS.rate;
  const voice = createVoice($('voice-btn'), location.name);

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
    const has = summary?.count > 0;
    $('tiles').replaceChildren(
      ...METRICS.map((m) => {
        const word = has ? levelWord(m, summary[m.key]) : '—';
        const level = has ? Math.min(3, Math.max(1, Math.round(summary[m.key]))) : '';
        const tile = el(
          'div',
          { className: `tile m-${m.key}` },
          icon(has ? `${m.key}${level}` : m.key, 'tile-icon'),
          el('strong', { textContent: word }),
          el('small', { textContent: m.label })
        );
        if (!has) tile.dataset.empty = '';
        tile.setAttribute('aria-label', `${m.label}: ${has ? word : 'no reports'}`);
        return tile;
      })
    );
    if (!has) {
      $('report-meta').textContent = 'No reports in the last hour';
    } else {
      const mins = Math.round((Date.now() - summary.lastReportAt) / 60000);
      $('report-meta').textContent = `${summary.count} report${summary.count === 1 ? '' : 's'} · last hour · newest ${mins < 1 ? 'just now' : `${mins} min ago`}`;
    }
  }

  // ----- fit -----
  function renderFit() {
    const fit = prefs ? evaluateFit(summary, prefs) : { verdict: 'none', parts: [] };
    $('fit-pill').dataset.verdict = fit.verdict;
    $('fit-pill').innerHTML = `${ICONS[VERDICT_ICON[fit.verdict]]}<span>${VERDICT[fit.verdict]}</span>`;
    $('fit-pill').querySelector('svg').classList.add('icon');

    const detail = $('fit-detail');
    detail.dataset.verdict = fit.verdict;
    detail.innerHTML = mascot(MOOD[fit.verdict]);
    detail.append(
      el(
        'div',
        {},
        el('p', { className: 'verdict', textContent: VERDICT_LONG[fit.verdict] }),
        ...(fit.parts.length
          ? [el('ul', {}, ...fit.parts.map((p) => el('li', {}, el('strong', { textContent: `${p.metric.label}: ` }), p.note)))]
          : [])
      )
    );
  }

  // ----- preferences sheet -----
  const prefsSheet = $('prefs-sheet');
  const openSheet = (dialog) => {
    if (dialog.open) return;
    onDialogOpen?.();
    dialog.showModal();
  };
  $('prefs-btn').addEventListener('click', () => openSheet(prefsSheet));
  $('fit-pill').addEventListener('click', () => openSheet(prefsSheet));
  $('prefs-done').addEventListener('click', () => prefsSheet.close());

  const draftPrefs = () => Object.fromEntries(METRICS.map((m) => [m.key, Number($(`pref-${m.key}`).value)]));
  const onPrefChange = () => {
    prefs = draftPrefs();
    savePrefs(prefs);
    renderFit();
  };
  $('prefs-fields').replaceChildren(
    ...METRICS.map((m) => prefSlider(m, prefs?.[m.key] ?? m.defaultPref, onPrefChange))
  );

  // ----- survey sheet -----
  const survey = $('survey');
  const form = $('survey-form');
  $('survey-title').textContent = `How is ${location.name} right now?`;
  $('survey-fields').replaceChildren(...METRICS.map((m) => metricPicker(m, { name: m.key, required: true })));

  function openSurvey() {
    form.reset();
    $('survey-error').textContent = '';
    openSheet(survey);
  }
  $('rate-btn').addEventListener('click', openSurvey);
  $('survey-cancel').addEventListener('click', () => survey.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const values = Object.fromEntries(METRICS.map((m) => [m.key, Number(data.get(m.key))]));
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await onSubmitReport(values);
      safeSet(lastReportKey, String(Date.now()));
      survey.close();
      toast('Thanks — that helps the next person.');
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

  function toast(text) {
    $('toast').replaceChildren(icon('heart'), text);
    $('toast').hidden = false;
    setTimeout(() => ($('toast').hidden = true), 3500);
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

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
