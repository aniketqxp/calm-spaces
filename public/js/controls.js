// Small DOM helpers and the form controls shared by the home and navigation pages.
import { METRICS, LEVELS, PREF_STEP, prefWord, loadPrefs, savePrefs } from './metrics.js';
import { ICONS } from './icons.js';

export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
export const icon = (name, className = 'icon') => el('span', { className, innerHTML: ICONS[name] });

// A 3-segment level meter, so a level reads at a glance and not only as a word.
// Averages fill partially: 2.4 shows two full segments and 40% of the third.
export function meter(value) {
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

// Survey: one fieldset per metric with a 3-way icon picker — quick to tap on arrival.
export function metricPicker(m, { name, value, required, onChange }) {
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
        return el('label', {}, input, el('span', { className: 'icon', innerHTML: ICONS[`${m.key}${i + 1}`] }), word, meter(i + 1));
      })
    )
  );
}

// Preferences: what suits you is relative, so it's a finer 5-step slider between
// the quiet / empty / dim end and the loud / busy / bright end.
export function prefSlider(m, value, onChange) {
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

// Fills #prefs-fields with sliders. Preferences count as set once the sheet is
// closed with Done, even if the defaults were kept.
export function mountPrefs(onChange) {
  const read = () => Object.fromEntries(METRICS.map((m) => [m.key, Number($(`pref-${m.key}`).value)]));
  const prefs = loadPrefs();
  $('prefs-fields').replaceChildren(
    ...METRICS.map((m) =>
      prefSlider(m, prefs?.[m.key] ?? m.defaultPref, () => {
        savePrefs(read());
        onChange(read());
      })
    )
  );
  return {
    commit() {
      savePrefs(read());
      onChange(read());
    },
  };
}

export function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function safeSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export function toast(text, iconName = 'heart') {
  const node = $('toast');
  node.replaceChildren(icon(iconName), text);
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (node.hidden = true), 3500);
}
