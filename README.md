# SpaceSense — campus study-space wayfinder (hackathon POC)

A browser-based 3D walkthrough that guides students to a study space, crowdsources
how **loud**, **crowded** and **bright** it is, and checks the space against each
student's own preferences.

- **Get there**: third-person walk with an on-screen joystick, a Transit-style floating
  instruction banner, a green route line and a GO button that auto-walks. Side corridors
  you don't need are there too, so the route actually has to guide you.
  On arrival a 3-question survey appears. Reports are averaged over a rolling 1-hour window.
- **My preferences**: three sliders (saved in the browser only). Each space is rated
  *Good fit / Could work / Probably not* against the last hour of reports.
- **Home** (`index.html`): an opening screen gives everyone a random gamer-style name and
  avatar colour (no sign-in). Then a search box, spaces ranked by how well they fit you right
  now, and a leaderboard. Every detail you log earns 10 points.
- **Directions** (`go.html?to=<id>`): the 3D walk to one space. The space forecast collapses
  to one line on phones and sits in the top-left corner on wide screens.

Demo flow: search "Marquee" → GO → survey on arrival (+points) → set preferences → fit verdict
→ back to home, where the recommendations re-rank.

## Stack

| Piece | What | Why |
|---|---|---|
| 3D | Three.js 0.160 (CDN, no build step) | Loads the UE5 export as a `.glb` |
| Hosting | Cloudflare Pages | Free, global CDN, one deploy for site + API |
| API | Pages Functions in `functions/api/` | `GET/POST /api/reports`, `GET /api/leaderboard` |
| Voice | Pre-recorded clips in `public/audio/` (ElevenLabs, via `scripts/record-voice.mjs`) | static files — no API key at runtime |
| Data | Cloudflare D1 (SQLite) | The 1-hour expiry is just `WHERE created_at > now - 1h` |

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:8788. Wrangler runs the functions and a local D1 database in `.wrangler/`.
The table is created automatically on first request.

Controls: joystick (bottom left, works with touch or mouse), or arrow keys / WASD. Drag the view to look around; the camera swings back behind you after a moment. **GO** walks the route for you.

## Deploy (once, about 5 minutes)

```bash
npx wrangler login
npx wrangler d1 create calm-spaces-db
```

Copy the `database_id` it prints into `wrangler.toml`, then:

```bash
npm run deploy
```

The first deploy asks to create the Pages project; accept. You get a `https://sheridan-spaces.pages.dev` URL to share (the old `calm-spaces.pages.dev`, which the printed QR encodes, redirects there — see `redirect/`).

## Swapping in the UE5 model

UE5 has no web export, so the model comes in as **glTF binary (.glb)** and is rendered by Three.js.

1. **Export from UE5**: select the level actors → *File → Export Selected* → `.glb`
   (or use the glTF Exporter plugin). Keep it under **25 MB**, which is the Cloudflare Pages per-file limit.
   Lower-poly meshes and 1K–2K JPG/WebP textures help. A larger file has to go on R2 instead.
2. Drop it into `public/models/campus.glb`.
3. In `public/config/locations.json` set `"model": { "url": "models/campus.glb", "scale": 1 }`.
   glTF is meters, Y-up. If things look 100× too big, set `scale` to `0.01` (UE uses centimeters).
4. Define the route, using **either**:
   - **In the model** (recommended): place empty actors named `WP_b214_01`, `WP_b214_02`, … along the
     route at floor level. They override the map's route automatically.
   - **In JSON**: the route in each location's text `map` (see below).
5. Collision is a raycast against every mesh in the model, so walls block movement with no extra setup.
6. **Ceilings**: the camera looks down from above, so a ceiling would hide everything. Either export
   without ceilings/roofs, or name those meshes with `Ceiling` or `Roof` in the name and they are
   hidden automatically.

## Made-up spaces and their maps

Each entry in `public/config/locations.json` has a `profile` (its typical noise / crowd / light
on a 1–3 scale, used when nobody has reported in the last hour) and a `map`: rows of text on a
1.5 m grid that becomes both the grey-box level and the home-page thumbnail.

| Char | Meaning |
|---|---|
| `#` | wall / outside |
| `.` | hallway |
| `r` | other room |
| `R` | the destination room |
| `S` | start |
| `1`–`9` | turns, in order |
| `G` | goal |
| `t` `b` `c` `p` | table, bookshelf, couch, plant (on top of the surrounding floor) |

The route runs S → 1 → 2 → … → G in straight lines, so each leg must be a clear row or column.

### Why not Pixel Streaming?

Pixel Streaming runs the real UE5 game on a cloud GPU and streams it to the browser as video.
It looks exactly like UE5, but every concurrent viewer needs their own GPU instance (paid services
such as Arcware or PureWeb), and the joystick, overlays and survey would have to be rebuilt inside UE5.
For an untextured, low-detail model, a `.glb` export rendered in the browser is free, works offline
once loaded, and needs no change to the rest of the app.

## Files

```
public/
  index.html                 opening screen + home (search, recommendations, leaderboard)
  go.html                    3D directions to one space (?to=<id>)
  styles.css                 SpaceSense design tokens (restyle everything from :root)
  config/locations.json      model URL, the spaces, their profiles and text maps
  js/home.js                 home page logic
  js/player.js               random name + colour per device
  js/floorplan.js            parses the text maps; SVG thumbnails
  js/controls.js             DOM helpers, survey pickers, preference sliders, toast
  js/main.js                 scene, third-person camera, blob avatar, movement, route overlay,
                             rotating minimap, directions, arrival
  js/placeholder.js          grey-box level built from a text map
  js/ui.js                   direction banner, space forecast card, survey and preference sheets
  js/joystick.js             on-screen touch/mouse joystick
  js/icons.js                inline Phosphor icons (MIT, phosphoricons.com)
  js/mascot.js               the SpaceSense blob SVG; its face follows the fit verdict
  assets/mascot.svg          the same blob as a file, for the splash and favicon
  js/metrics.js              the 3 variables, their wording, fit scoring
functions/api/reports.js     GET summaries / POST a log (D1); awards points
functions/api/leaderboard.js top 10 contributors + your rank
scripts/record-voice.mjs     records the voice clips once: node --env-file=.dev.vars scripts/record-voice.mjs
```

## Tuning knobs

- Rolling window: `WINDOW_MS` in `functions/api/reports.js`
- Fit rule: `evaluateFit` in `js/metrics.js` (within half a level = good, under 1.5 = "could work", otherwise not a fit)
- Points per detail: `POINTS_PER_METRIC` in `js/metrics.js` and `functions/api/reports.js`
- Re-survey cooldown: `REPORT_COOLDOWN_MS` in `js/ui.js`
- Walk speed, camera distance, follow rate, off-route distance, minimap range (`MINI_HALF`): top of `js/main.js`
