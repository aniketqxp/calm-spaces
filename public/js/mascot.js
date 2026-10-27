// The SpaceSense blob. Its face follows how well the space suits you right now.
// public/assets/mascot.svg is mascot('happy') saved as a file for the favicon.
// Pass a colour to draw a player's own avatar; the default is the brand blue.
import { tint } from './player.js';

const MOUTHS = {
  happy: '<path d="M53 71q7 7 14 0" fill="none" stroke="#1d2f5e" stroke-width="3" stroke-linecap="round"/>',
  neutral: '<path d="M54 73h12" fill="none" stroke="#1d2f5e" stroke-width="3" stroke-linecap="round"/>',
  sad: '<path d="M54 75q6-5 12 0" fill="none" stroke="#1d2f5e" stroke-width="3" stroke-linecap="round"/>',
};

let uid = 0;

export function mascot(mood = 'happy', color = '#6b95f0') {
  const id = `blob${uid++}`;
  return `<svg viewBox="0 0 120 108" aria-hidden="true">
  <defs>
    <radialGradient id="${id}" cx="0.35" cy="0.25" r="0.85">
      <stop offset="0" stop-color="${tint(color, 0.75)}"/><stop offset="0.55" stop-color="${tint(color, 0.35)}"/><stop offset="1" stop-color="${color}"/>
    </radialGradient>
  </defs>
  <ellipse cx="60" cy="100" rx="38" ry="5" fill="#1d2f5e" opacity="0.1"/>
  <path d="M22 94C9 94 7 80 12 66 18 40 32 13 60 12s42 28 48 54c5 14 3 28-10 28-12 1-24-2-38-1-14 1-26 1-38 1z" fill="url(#${id})"/>
  <ellipse cx="42" cy="32" rx="11" ry="6" fill="#fff" opacity="0.55" transform="rotate(-30 42 32)"/>
  <ellipse cx="38" cy="70" rx="7" ry="4" fill="#ff8fb1" opacity="0.5"/>
  <ellipse cx="82" cy="70" rx="7" ry="4" fill="#ff8fb1" opacity="0.5"/>
  <ellipse cx="48" cy="58" rx="4.5" ry="6.5" fill="#1d2f5e"/>
  <ellipse cx="72" cy="58" rx="4.5" ry="6.5" fill="#1d2f5e"/>
  <circle cx="49.5" cy="55.5" r="1.6" fill="#fff"/>
  <circle cx="73.5" cy="55.5" r="1.6" fill="#fff"/>
  ${MOUTHS[mood] ?? MOUTHS.happy}
</svg>`;
}
