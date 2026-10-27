// GET /api/tts?kind=right&m=15&place=B214  -> audio/mpeg of a spoken direction
//
// The server builds the sentence from a fixed set of phrases, so this endpoint can't be
// used to speak arbitrary text on our ElevenLabs credits. Each phrase is cached at the
// edge and in the browser, so a given instruction is only synthesized once.

const VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Sarah: soft, calm
const MODEL_ID = 'eleven_flash_v2_5'; // lowest latency and cost
const PLACE_RE = /^[A-Za-z0-9 -]{1,24}$/;

const PHRASES = {
  right: (m) => `Turn right in ${m} metres.`,
  left: (m) => `Turn left in ${m} metres.`,
  straight: (m) => `Continue straight for ${m} metres.`,
  ahead: (m, place) => `${place} is ahead, in ${m} metres.`,
  arrive: (m, place) => `You've arrived at ${place}.`,
  off: () => `You're off route. Head back to the blue line.`,
};

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind');
  const m = Math.round(Number(url.searchParams.get('m')) || 0);
  const place = url.searchParams.get('place') || '';
  if (!PHRASES[kind] || m < 0 || m > 500 || (place && !PLACE_RE.test(place))) {
    return new Response('Bad request', { status: 400 });
  }
  if (!env.ELEVENLABS_API_KEY) return new Response('Voice is not configured', { status: 503 });

  const text = PHRASES[kind](m, place);
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/tts/${VOICE_ID}/${encodeURIComponent(text)}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const res = new Response(hit.body, hit);
    res.headers.set('x-tts-cache', 'hit');
    return res;
  }

  const upstream = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_64`,
    {
      method: 'POST',
      headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: MODEL_ID,
        voice_settings: { stability: 0.7, similarity_boost: 0.75 },
      }),
    }
  );
  if (!upstream.ok) {
    console.error('ElevenLabs TTS failed', upstream.status, await upstream.text());
    return new Response('Voice unavailable', { status: 502 });
  }

  const response = new Response(upstream.body, {
    headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=604800', 'x-tts-cache': 'miss' },
  });
  waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}
