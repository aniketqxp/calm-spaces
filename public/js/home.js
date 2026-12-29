// Splash + home: search for a space, see spaces ranked by how they fit you right
// now, set preferences, and the contributor leaderboard.
import { METRICS, levelWord, prefWord, loadPrefs, rankLocations, conditionSourceText } from './metrics.js';
import { ICONS } from './icons.js';
import { mascot } from './mascot.js';
import { parseMap, planSVG } from './floorplan.js';
import { getPlayer } from './player.js';
import { $, el, icon, meter, mountPrefs } from './controls.js';

const POLL_MS = 10_000;
const BADGE = { good: 'Good fit!', maybe: 'Could work', poor: 'Not a fit now', unknown: 'No data yet' };
// The SpaceSense pin: an open ring, a dot, and a chevron pointing down to the spot.
const LOGO = `<svg viewBox="0 0 64 80" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
  <path d="M15 44A23 23 0 1 1 49 44"/><circle cx="32" cy="29" r="6" fill="currentColor" stroke="none"/><path d="M20 56l12 13 12-13"/>
</svg>`;

const config = await fetch('config/locations.json').then((r) => r.json());
const locations = config.locations;
const plans = Object.fromEntries(locations.map((l) => [l.id, parseMap(l.map)]));
const player = getPlayer();
let prefs = loadPrefs();
let summaries = {};

// ---------- splash ----------
$('splash-logo').innerHTML = LOGO;
$('brand-logo').innerHTML = LOGO;
$('splash-bg').innerHTML = planSVG(plans[locations[0].id]);
$('splash-avatar').innerHTML = mascot('happy', player.color);
$('splash-name').textContent = player.name;
$('splash-name').style.color = player.color;
$('enter-btn').innerHTML = ICONS.next;

function showHome() {
  $('splash').hidden = true;
  $('home').hidden = false;
  if (!location.hash) history.replaceState(null, '', '#home');
}
$('enter-btn').addEventListener('click', () => {
  showHome();
  $('home-title').focus();
});
// Coming back from directions (./#home) skips the splash.
if (location.hash === '#home' || location.hash === '#leaderboard') showHome();

// ---------- greeting ----------
const hour = new Date().getHours();
$('greet-time').textContent = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
$('greet-name').textContent = player.name;
$('home-avatar').innerHTML = mascot('happy', player.color);
$('search-icon').innerHTML = ICONS.search;
$('prefs-card-icon').innerHTML = ICONS.sliders;
$('prefs-card-chevron').innerHTML = ICONS.chevron;
$('lb-icon').innerHTML = ICONS.trophy;

// ---------- preferences ----------
const prefsSheet = $('prefs-sheet');
const prefsForm = mountPrefs((p) => {
  prefs = p;
  render();
});
$('prefs-card').addEventListener('click', () => prefsSheet.showModal());
$('prefs-done').addEventListener('click', () => {
  prefsForm.commit();
  prefsSheet.close();
});

function renderPrefsCard() {
  $('prefs-summary').textContent = prefs
    ? `You’ve set up ${METRICS.length} preferences · ${METRICS.map((m) => prefWord(m, prefs[m.key])).join(', ')}`
    : 'Not set yet — tell us what helps you focus';
}

// ---------- space cards ----------
const href = (l) => `go.html?to=${encodeURIComponent(l.id)}`;

function chips(now) {
  const sourceWord = { live: 'live', typical: 'typical', none: 'no data' };
  return el(
    'span',
    { className: 'chips' },
    ...METRICS.map((m) => {
      const has = now[m.key] != null;
      const src = sourceWord[now.sources?.[m.key]] ?? 'no data';
      const level = has ? Math.min(3, Math.max(1, Math.round(now[m.key]))) : 0;
      return el(
        'span',
        { className: `chip m-${m.key}`, title: `${m.label} (${src})` },
        icon(has ? `${m.key}${level}` : m.key),
        el('span', { className: 'visually-hidden', textContent: `${m.label}: ` }),
        has ? levelWord(m, now[m.key]) : '—',
        el('span', { className: 'visually-hidden', textContent: ` (${src})` }),
        meter(has ? now[m.key] : 0)
      );
    })
  );
}

// No badge until preferences are set — "fit" means nothing without them.
function badge(fit) {
  if (fit.verdict === 'none') return [];
  const node = el('span', { className: 'badge', textContent: BADGE[fit.verdict] });
  node.dataset.verdict = fit.verdict;
  return [node];
}

function card({ location, now, fit }) {
  const link = el(
    'a',
    { className: 'card', href: href(location) },
    el('span', { className: 'thumb', innerHTML: planSVG(plans[location.id]) }),
    el(
      'span',
      { className: 'card-body' },
      ...badge(fit),
      el('strong', { className: 'card-name', textContent: location.name }),
      el('span', { className: 'card-meta' }, icon('pin'), location.building),
      chips(now),
      el('span', { className: 'card-source', textContent: conditionSourceText(now) })
    )
  );
  link.dataset.id = location.id;
  return el('li', {}, link);
}

// Re-rendering on every poll would steal keyboard focus, so only touch the DOM
// when something visible changed, and put focus back on the same card.
const lastKey = {};
function replaceList(list, key, items) {
  if (lastKey[list.id] === key) return;
  lastKey[list.id] = key;
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  list.replaceChildren(...items);
  if (focused) list.querySelector(`[data-id="${focused}"]`)?.focus();
}

function render() {
  renderPrefsCard();
  const ranked = rankLocations(locations, summaries, prefs);
  $('rec-sub').textContent = prefs
    ? 'Ranked by how well each fits you right now.'
    : 'Set your preferences and these re-rank to suit you.';
  replaceList($('recs'), JSON.stringify(ranked.map((r) => [r.location.id, r.fit.verdict, r.now])), ranked.map(card));
  renderResults();
}

// ---------- search ----------
const search = $('search');
function matches() {
  const q = search.value.trim().toLowerCase();
  if (!q) return null;
  return rankLocations(locations, summaries, prefs).filter(({ location: l }) =>
    `${l.name} ${l.short ?? ''} ${l.building}`.toLowerCase().includes(q)
  );
}
function renderResults() {
  const found = matches();
  $('results').hidden = !found;
  if (!found) {
    $('search-status').textContent = '';
    return;
  }
  $('search-status').textContent = found.length ? `${found.length} space${found.length === 1 ? '' : 's'} found` : 'No spaces match';
  const items = found.length
    ? found.map(({ location, fit }) => {
        const link = el(
          'a',
          { className: 'result', href: href(location) },
          icon('pin'),
          el('span', {}, el('strong', { textContent: location.name }), el('small', { textContent: location.building })),
          ...badge(fit)
        );
        link.dataset.id = location.id;
        return el('li', {}, link);
      })
    : [el('li', { className: 'result empty', textContent: 'No spaces match. Try “Marquee”.' })];
  replaceList($('results'), search.value + JSON.stringify(found.map((f) => [f.location.id, f.fit.verdict])), items);
}
search.addEventListener('input', () => renderResults());
// Enter goes straight to the top match.
$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const first = matches()?.[0];
  if (first) location.href = href(first.location);
});

// ---------- leaderboard ----------
function renderLeaderboard({ top, you }) {
  $('points-chip').innerHTML = `${ICONS.star}<span>${you?.points ?? 0} pts</span>`;
  $('points-chip').setAttribute('aria-label', `${you?.points ?? 0} points. See leaderboard`);
  const rows = top.length
    ? top.map((p, i) =>
        el(
          'li',
          { className: p.you ? 'me' : '' },
          el('span', { className: 'lb-rank', textContent: String(i + 1) }),
          el('span', { className: 'avatar tiny', innerHTML: mascot('happy', p.color) }),
          el('span', { className: 'lb-name', textContent: p.you ? `${p.name} (you)` : p.name }),
          el('span', { className: 'lb-points', textContent: `${p.points} pts` })
        )
      )
    : [el('li', { className: 'lb-empty', textContent: 'No one has logged a space yet. Be the first!' })];
  replaceList($('lb'), JSON.stringify(top), rows);
  $('lb-you').textContent = you
    ? `You’re #${you.rank} with ${you.points} points.`
    : 'Log a space when you arrive to get on the board.';
}

// ---------- data ----------
// Each feed fails on its own: offline or a bad response just keeps the last
// data (or each space's typical profile), without blanking the other feed.
const getJSON = (url) =>
  fetch(url)
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);

async function refresh() {
  const [r, lb] = await Promise.all([getJSON('api/reports'), getJSON(`api/leaderboard?player=${encodeURIComponent(player.id)}`)]);
  if (r?.summaries) summaries = r.summaries;
  if (lb?.top) renderLeaderboard(lb);
  render();
}
renderLeaderboard({ top: [], you: null });
render();
refresh();
setInterval(refresh, POLL_MS);
