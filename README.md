# Calm Spaces — campus study-space wayfinder (hackathon POC)

A browser-based 3D walkthrough that guides students to a study space, crowdsources
how **loud**, **crowded** and **bright** it is, and checks the space against each
student's own preferences.

- **Get there**: third-person walk with an on-screen joystick, a Transit-style floating
  instruction banner, a green route line and a GO button that auto-walks. Side corridors
  you don't need are there too, so the route actually has to guide you.
  On arrival a 3-question survey appears. Reports are averaged over a rolling 1-hour window.
- **My preferences**: three sliders (saved in the browser only). Each space is rated
  *Good fit / Could work / Probably not* against the last hour of reports.

## Stack

| Piece | What | Why |
|---|---|---|
| 3D | Three.js 0.160 (CDN, no build step) | Loads the UE5 export as a `.glb` |
| Hosting | Cloudflare Pages | Free, global CDN, one deploy for site + API |
| API | Pages Functions: `functions/api/reports.js` | `GET/POST /api/reports` |
| Voice | Pages Function `functions/api/tts.js` → ElevenLabs | `GET /api/tts?kind=right&m=15` (fixed phrases only) |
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

The first deploy asks to create the Pages project; accept. You get a `https://calm-spaces.pages.dev` URL to share.

## Swapping in the UE5 model

UE5 has no web export, so the model comes in as **glTF binary (.glb)** and is rendered by Three.js.

1. **Export from UE5**: select the level actors → *File → Export Selected* → `.glb`
   (or use the glTF Exporter plugin). Keep it under **25 MB**, which is the Cloudflare Pages per-file limit.
   Lower-poly meshes and 1K–2K JPG/WebP textures help. A larger file has to go on R2 instead.
2. Drop it into `public/models/campus.glb`.
3. In `public/config/locations.json` set `"model": { "url": "models/campus.glb", "scale": 1 }`.
   glTF is meters, Y-up. If things look 100× too big, set `scale` to `0.01` (UE uses centimeters).
4. Set `start.position` / `start.facing` to where the student begins.
5. Define the route, using **either**:
   - **In the model** (recommended): place empty actors named `WP_b214_01`, `WP_b214_02`, … along the
     route at floor level. They override the JSON path automatically.
   - **In JSON**: edit `locations[].path` as `[x, z]` points in meters.
6. Collision is a raycast against every mesh in the model, so walls block movement with no extra setup.
7. **Ceilings**: the camera looks down from above, so a ceiling would hide everything. Either export
   without ceilings/roofs, or name those meshes with `Ceiling` or `Roof` in the name and they are
   hidden automatically.

The demo uses the first entry in `locations` only.

### Why not Pixel Streaming?

Pixel Streaming runs the real UE5 game on a cloud GPU and streams it to the browser as video.
It looks exactly like UE5, but every concurrent viewer needs their own GPU instance (paid services
such as Arcware or PureWeb), and the joystick, overlays and survey would have to be rebuilt inside UE5.
For an untextured, low-detail model, a `.glb` export rendered in the browser is free, works offline
once loaded, and needs no change to the rest of the app.

## Files

```
public/
  index.html, styles.css     UI shell + atmo design tokens (restyle everything from :root)
  config/locations.json      model URL, start point, destinations + routes
  js/main.js                 scene, third-person camera, blob avatar, movement, route overlay,
                             rotating minimap, directions, arrival
  js/placeholder.js          grey-box floor plan (edit AREAS to change the layout)
  js/ui.js                   direction banner, space forecast card, survey and preference sheets
  js/joystick.js             on-screen touch/mouse joystick
  js/icons.js                inline Phosphor icons (MIT, phosphoricons.com)
  js/mascot.js               the atmo blob SVG; its face follows the fit verdict
  assets/mascot.svg          the same blob as a file, for the splash and favicon
  js/metrics.js              the 3 variables, their wording, fit scoring
functions/api/reports.js     GET summary / POST report (D1)
functions/api/tts.js         ElevenLabs proxy; needs the ELEVENLABS_API_KEY secret (.dev.vars locally)
```

## Tuning knobs

- Rolling window: `WINDOW_MS` in `functions/api/reports.js`
- Fit rule: `evaluateFit` in `js/metrics.js` (within half a level = good, under 1.5 = "could work", otherwise not a fit)
- Re-survey cooldown: `REPORT_COOLDOWN_MS` in `js/ui.js`
- Walk speed, camera distance, follow rate, off-route distance, minimap range (`MINI_HALF`): top of `js/main.js`
