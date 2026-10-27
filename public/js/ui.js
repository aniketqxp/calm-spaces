// All DOM work: floating direction banner, destination card, preference and survey sheets.
import { METRICS, LEVELS, levelWord, evaluateFit, loadPrefs, savePrefs } from './metrics.js';
import { ICONS } from './icons.js';

const REPORT_COOLDOWN_MS = 15 * 60 * 1000;
const VERDICT = {
  none: 'Set preferences',
  unknown: 'No data yet',
  good: 'Good fit',
  maybe: 'Could work',
  poor: 'Not a fit now',
};
const VERDICT_LONG = {
  unknown: 'No one has reported on this space in the last hour, so we can’t tell yet.',
  good: 'Good fit for you right now',
  maybe: 'Could work for you',
  poor: 'Probably not a good fit right now',
};

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const icon = (name) => el('span', { className: 'icon', innerHTML: ICONS[name] });

export function createUI({ location, onToggleGuide, onSubmitReport, onDialogOpen }) {
  let summary = null;
  let prefs = loadPrefs();
  const lastReportKey = `calmspaces.lastReport.${location.id}`;

  $('loc-name').textContent = location.name;
  document.title = `${location.name} · Calm Spaces`;
  $('prefs-btn').innerHTML = ICONS.sliders;
  $('rate-btn').innerHTML = ICONS.rate;

  // ----- direction banner -----
  let lastBanner = '';
  function setDirections({ kind, title, sub, remaining }) {
    const key = kind + title + sub;
    if (key !== lastBanner) {
      lastBanner = key;
      $('banner').dataset.kind = kind;
      $('banner-icon').innerHTML = ICONS[kind];
      $('banner-title').textContent = title;
      $('banner-sub').textContent = sub;
    }
    const meta = [location.building, remaining > 0 ? `${Math.round(remaining)} m away` : 'You’re here']
      .filter(Boolean)
      .join(' · ');
    if ($('loc-meta').textContent !== meta) $('loc-meta').textContent = meta;
  }

  // ----- GO button -----
  $('go-btn').addEventListener('click', onToggleGuide);
  function setGuiding(on) {
    $('go-btn').textContent = on ? 'STOP' : 'GO';
    $('go-btn').setAttribute('aria-pressed', String(on));
    $('go-btn').setAttribute('aria-label', on ? 'Stop guiding' : 'Guide me there');
  }

  // ----- live conditions chips -----
  function renderConditions() {
    const has = summary?.count > 0;
    $('chips').replaceChildren(
      ...METRICS.map((m) => {
        const chip = el('span', { className: 'chip', title: m.label }, icon(m.key), has ? levelWord(m, summary[m.key]) : '—');
        chip.setAttribute('aria-label', `${m.label}: ${has ? levelWord(m, summary[m.key]) : 'no reports'}`);
        return chip;
      })
    );
    if (!has) {
      $('report-meta').textContent = 'No reports in the last hour';
    } else {
      const mins = Math.round((Date.now() - summary.lastReportAt) / 60000);
      $('report-meta').textContent = `${summary.count} report${summary.count === 1 ? '' : 's'} · last hour · newest ${mins < 1 ? 'just now' : `${mins} min ago`}`;
    }
  }

  // ----- fit (phase 2) -----
  function renderFit() {
    const fit = prefs ? evaluateFit(summary, prefs) : { verdict: 'none', parts: [] };
    $('fit-pill').dataset.verdict = fit.verdict;
    $('fit-pill').textContent = VERDICT[fit.verdict];

    const detail = $('fit-detail');
    detail.dataset.verdict = fit.verdict;
    if (fit.verdict === 'none') return detail.replaceChildren();
    detail.replaceChildren(
      el('p', { className: 'verdict', textContent: VERDICT_LONG[fit.verdict] }),
      ...(fit.parts.length
        ? [el('ul', {}, ...fit.parts.map((p) => el('li', {}, el('strong', { textContent: `${p.metric.label}: ` }), p.note)))]
        : [])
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
  $('prefs-loc').textContent = location.name;

  const draftPrefs = () => Object.fromEntries(METRICS.map((m) => [m.key, Number($(`pref-${m.key}`).value)]));
  $('prefs-fields').replaceChildren(
    ...METRICS.map((m) => {
      const value = prefs?.[m.key] ?? m.defaultPref;
      const output = el('output', { textContent: levelWord(m, value) });
      const input = el('input', { type: 'range', id: `pref-${m.key}`, min: 1, max: LEVELS, step: 1, value });
      input.setAttribute('aria-valuetext', levelWord(m, value));
      input.addEventListener('input', () => {
        const word = levelWord(m, input.value);
        output.textContent = word;
        input.setAttribute('aria-valuetext', word);
        prefs = draftPrefs();
        savePrefs(prefs);
        renderFit();
      });
      return el(
        'div',
        { className: 'pref' },
        el('label', { htmlFor: input.id }, icon(m.key), el('span', { textContent: m.label }), output),
        input
      );
    })
  );

  // ----- survey sheet -----
  const survey = $('survey');
  const form = $('survey-form');
  $('survey-title').textContent = `How is ${location.name} right now?`;
  $('survey-fields').replaceChildren(
    ...METRICS.map((m) =>
      el(
        'fieldset',
        {},
        el('legend', {}, icon(m.key), m.label),
        el(
          'div',
          { className: 'choices' },
          ...m.levels.map((word, i) =>
            el('label', {}, el('input', { type: 'radio', name: m.key, value: i + 1, required: true }), el('span', { textContent: word }))
          )
        )
      )
    )
  );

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
    $('toast').textContent = text;
    $('toast').hidden = false;
    setTimeout(() => ($('toast').hidden = true), 3500);
  }

  function setSummary(s) {
    summary = s;
    renderConditions();
    renderFit();
  }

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
