// Records every spoken direction once into public/audio/, so the site plays static
// files and never calls ElevenLabs at runtime. Re-run after adding a location:
//   node --env-file=.dev.vars scripts/record-voice.mjs
// Existing clips are skipped, so only new phrases cost credits.
import fs from 'node:fs';

const VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Sarah: soft, calm
const MODEL_ID = 'eleven_flash_v2_5';
const MAX_M = 30; // longest route leg is 24 m; the client clamps to this
const OUT = new URL('../public/audio/', import.meta.url);

const { locations } = JSON.parse(fs.readFileSync(new URL('../public/config/locations.json', import.meta.url)));
const distances = Array.from({ length: MAX_M / 5 }, (_, i) => (i + 1) * 5);

const clips = { off: `You're off route. Head back to the blue line.` };
for (const m of distances) {
  clips[`right-${m}`] = `Turn right in ${m} metres.`;
  clips[`left-${m}`] = `Turn left in ${m} metres.`;
  clips[`straight-${m}`] = `Continue straight for ${m} metres.`;
}
for (const l of locations) {
  clips[`arrive-${l.id}`] = `You've arrived at ${l.name}.`;
  for (const m of distances) clips[`ahead-${m}-${l.id}`] = `${l.name} is ahead, in ${m} metres.`;
}

const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('ELEVENLABS_API_KEY is not set (run with --env-file=.dev.vars)');
fs.mkdirSync(OUT, { recursive: true });

let made = 0;
for (const [name, text] of Object.entries(clips)) {
  const file = new URL(`${name}.mp3`, OUT);
  if (fs.existsSync(file)) continue;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: MODEL_ID, voice_settings: { stability: 0.7, similarity_boost: 0.75 } }),
  });
  if (!res.ok) throw new Error(`${name}: ElevenLabs ${res.status} ${await res.text()}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  made++;
}
console.log(`${made} recorded, ${Object.keys(clips).length} clips total`);
