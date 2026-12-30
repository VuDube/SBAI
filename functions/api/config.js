// GET /api/config — feature flags + model catalog (read-only; seeded by model-catalog.yml via /api/admin/catalog).
// `modes.adult` is the operator's Decision 1 (C.7): adult generation only when the operator enabled it.
import { json } from '../lib/http.js';

export async function onRequestGet({ request, env }) {
  const cfg = (await env.KV.get('config', 'json')) || { modes: { adult: false }, flags: {} };
  const catalog = (await env.KV.get('catalog', 'json')) || null;
  return json({
    modes: cfg.modes || { adult: false },
    flags: cfg.flags || {},
    video: cfg.video || null,
    models: catalog,
    strict_book: (await env.KV.get('strict_book')) === 'on',
  });
}
