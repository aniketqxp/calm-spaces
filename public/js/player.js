// Who you are in SpaceSense: a random gamer-style name and avatar colour, made on first
// visit and kept on this device. No sign-in — the id only ties your points together.

const STORE_KEY = 'calmspaces.player';
const ADJECTIVES = ['Misty', 'Cozy', 'Pixel', 'Neon', 'Velvet', 'Comet', 'Lunar', 'Mellow', 'Turbo', 'Echo', 'Frosty', 'Sunny', 'Hushed', 'Cosmic', 'Jolly', 'Breezy', 'Mossy', 'Zippy'];
const ANIMALS = ['Otter', 'Fox', 'Panda', 'Koala', 'Owl', 'Moth', 'Gecko', 'Narwhal', 'Badger', 'Lynx', 'Puffin', 'Yeti', 'Wombat', 'Heron', 'Axolotl', 'Capybara', 'Quokka', 'Sloth'];
// Distinct hues, each dark enough to read as text on white.
export const COLORS = ['#3d6fe0', '#e0436b', '#1f9a68', '#d9780f', '#8a55e6', '#0f8fb0', '#c8402c', '#a8790a', '#c04fb6', '#2b9a8c', '#5a63e8', '#e05d2a'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function create() {
  return {
    id: crypto.randomUUID?.() ?? `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    name: `${pick(ADJECTIVES)}${pick(ANIMALS)}${10 + Math.floor(Math.random() * 90)}`,
    color: pick(COLORS),
  };
}

export function getPlayer() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved?.id && saved.name && saved.color) return saved;
  } catch {}
  const player = create();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(player));
  } catch {
    // Private mode: a new identity each visit, which is fine for a demo.
  }
  return player;
}

// Mix a #rrggbb colour towards white (amount 0-1), for avatar highlights.
export function tint(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift) => Math.round(((n >> shift) & 255) + (255 - ((n >> shift) & 255)) * amount);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}
