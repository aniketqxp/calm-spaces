// Spoken directions from pre-recorded clips in audio/ (see scripts/record-voice.mjs).
// Off by default; the choice is remembered. Speaks only when the instruction itself
// changes, never the ticking distance, and waits for it to settle so a brief wobble
// off the line doesn't trigger a voice prompt.
import { ICONS } from './icons.js';

const STORE_KEY = 'calmspaces.voice';
const SETTLE_MS = 700;
const MAX_M = 30; // clips are recorded for 5–30 m
const bucket = (m) => Math.min(MAX_M, Math.max(5, Math.round(m / 5) * 5));

export function createVoice(button, placeId) {
  const audio = new Audio();
  let on = safeGet() === 'on';
  let current = null; // latest direction
  let spokenKey = '';
  let pendingKey = '';
  let timer = 0;

  function urlFor(dir) {
    const kind = dir.kind === 'straight' && dir.title.endsWith('ahead') ? 'ahead' : dir.kind;
    const m = bucket(dir.toNext ?? 0);
    const name = kind === 'off' ? 'off' : kind === 'arrive' ? `arrive-${placeId}` : kind === 'ahead' ? `ahead-${m}-${placeId}` : `${kind}-${m}`;
    return `audio/${encodeURIComponent(name)}.mp3`;
  }

  function speak() {
    if (!on || !current) return;
    spokenKey = current.kind + current.title;
    audio.src = urlFor(current);
    audio.play().catch(() => {}); // no audio is fine; the banner still says it
  }

  function render() {
    button.innerHTML = on ? ICONS.speaker : ICONS.speakerOff;
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Turn spoken directions off' : 'Turn spoken directions on');
  }

  button.addEventListener('click', () => {
    on = !on;
    safeSet(on ? 'on' : 'off');
    render();
    if (on) speak(); // inside the tap, which also unlocks audio on mobile
    else audio.pause();
  });
  render();

  return {
    // Called every frame.
    update(dir) {
      current = dir;
      const key = dir.kind + dir.title;
      if (key === pendingKey) return;
      pendingKey = key;
      clearTimeout(timer);
      if (key !== spokenKey) timer = setTimeout(speak, SETTLE_MS);
    },
  };
}

function safeGet() {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}
function safeSet(value) {
  try {
    localStorage.setItem(STORE_KEY, value);
  } catch {}
}
