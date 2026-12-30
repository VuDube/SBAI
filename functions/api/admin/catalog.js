// POST /api/admin/catalog — seed the KV model catalog (target of model-catalog.yml, M.4).
// Accepts { pollinations:[names], horde:{quality,general,nsfw}, horde_all:[names] }.
import { json } from '../../lib/http.js';

export async function onRequestPost({ request, env }) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b !== 'object') return json({ error: 'Invalid JSON' }, 400);

  const catalog = {
    updated: new Date().toISOString(),
    pollinations: Array.isArray(b.pollinations) ? b.pollinations : null,
    horde: b.horde && typeof b.horde === 'object' ? b.horde : null,
    horde_all: Array.isArray(b.horde_all) ? b.horde_all : null,
  };
  await env.KV.put('catalog', JSON.stringify(catalog));

  if (Array.isArray(b.horde?.quality) && b.horde.quality.length) {
    await env.KV.put('horde_models:quality', JSON.stringify(b.horde.quality));
  }
  if (Array.isArray(b.horde?.nsfw) && b.horde.nsfw.length) {
    await env.KV.put('horde_models:nsfw', JSON.stringify(b.horde.nsfw));
  }
  return json({ ok: true, catalog });
}
