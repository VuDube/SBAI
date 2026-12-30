// GET /api/horde-status?id= — thin poll of AI Horde check/status.
// Contract (E.1, verified): check → {finished, wait, queue_position}; status → generations[].{img(base64 webp), seed, censored}.
import { json } from '../lib/http.js';

const HORDE = 'https://stablehorde.net/api/v2';
const headers = (env) => ({
  apikey: env.AI_HORDE_KEY || '0000000000',
  'Client-Agent': 'SBAIStudio:1.0:api',
});

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('id');
  if (!id || !/^[a-f0-9-]{8,64}$/i.test(id)) return json({ error: 'id required' }, 400);

  const c = await fetch(`${HORDE}/generate/check/${id}`, { headers: headers(env) })
    .then((r) => r.json());
  if (!c.finished) {
    return json({ finished: false, queue_position: c.queue_position, wait_time: c.wait_time });
  }
  const s = await fetch(`${HORDE}/generate/status/${id}`, { headers: headers(env) })
    .then((r) => r.json());
  return json({
    finished: true,
    generations: (s.generations || []).map((g) => ({ img: g.img, seed: g.seed, censored: g.censored })),
  });
}
