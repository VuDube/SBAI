// POST /api/generate — firewall → rate limit → audit → dispatch.
// Contracts verified 30 Dec 2026 (brief Part E):
// - Pollinations Classic: no key; documented params width/height/seed/safe; 1 image / 45 s / IP (402 upstream);
//   model/nologo/private silently accepted but UNDOCUMENTED → kill-switch flag `flag:poll_extras`.
// - AI Horde: anonymous key 0000000000; nsfw/censor_nsfw/replacement_filter; r2:false → base64 webp
//   (r2:true URLs expire in 30 minutes — never used); img2img: source_image base64 webp.
// Adult mode NEVER routes to Pollinations (baseline filter exists regardless of safe=false).
import { screen, NEGATIVE_SAFETY } from '../lib/firewall.js';
import { json, sha256, clamp } from '../lib/http.js';

const POLL = 'https://image.pollinations.ai';
const HORDE = 'https://stablehorde.net/api/v2';

// Verified live catalog (E.1) — refreshed daily into KV by model-catalog.yml (M.4)
const HORDE_MODELS = {
  quality: ['Flux.1-Schnell fp8 (Compact)'],
  general: ['AlbedoBase XL (SDXL)'],
  nsfw: ['WAI-NSFW-illustrious-SDXL', 'Grapefruit Hentai', 'AbyssOrangeMix-AfterDark'],
};

// Area budget: Pollinations default max area = 768×768 (verified, E.1)
const AREA = { '1:1': [768, 768], '4:5': [680, 850], '9:16': [552, 981], '16:9': [981, 552] };
// Horde supports up to 1024 (larger costs queue time — keep quality presets ≤ 1024)
const HORDE_AREA = { '1:1': [1024, 1024], '4:5': [819, 1024], '9:16': [576, 1024], '16:9': [1024, 576] };

const pickArea = (map, aspect, w, h, lo, hi, d) => {
  if (aspect && map[aspect]) return map[aspect];
  if (Number.isFinite(Number(w)) && Number.isFinite(Number(h))) {
    return [clamp(w, lo, hi, d), clamp(h, lo, hi, d)];
  }
  return [d, d];
};

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }

  const prompt = String(b.prompt || '').trim();
  if (!prompt || prompt.length > 2000) return json({ error: 'Prompt required (1–2000 chars)' }, 400);

  const mode = b.mode === 'adult' ? 'adult' : 'safe';
  if (mode === 'adult') {                                     // C.2 — server-side mode enforcement
    const cfg = (await env.KV.get('config', 'json')) || {};
    if (cfg.modes?.adult !== true) {
      return json({ error: 'Adult mode is not enabled on this deployment (operator Decision 1)' }, 403);
    }
    if (b.consent !== true) {
      return json({ error: 'Adult mode requires the 18+ fictional-adults attestation' }, 422);
    }
  }

  const hit = screen(prompt, mode);                           // C.3 — before ANY provider call
  if (hit) return json({ error: hit.message, tier: hit.tier }, 422);

  const ip = request.headers.get('cf-connecting-ip') || '0.0.0.0';
  const ipHash = await sha256(ip + (env.IP_SALT || 'no-salt'));
  const id = crypto.randomUUID();
  const now = Date.now();
  const seed = Number.isFinite(Number(b.seed)) && b.seed !== '' && b.seed !== undefined
    ? Math.abs(Math.floor(Number(b.seed))) % 1e9
    : Math.floor(Math.random() * 1e9);

  // Routing (E.4): explicit choice honored; Auto = clean→Pollinations, adult→Horde (never silently degrades).
  const provider = b.provider === 'pollinations' || b.provider === 'horde'
    ? b.provider
    : (mode === 'adult' ? 'horde' : 'pollinations');

  if (provider === 'pollinations') {
    // Rate limit: Pollinations path = 1 image / 45 s / IP (verified, E.1). Horde path: no such limit.
    const row = await env.DB.prepare('SELECT window_start FROM rate_limits WHERE key = ?')
      .bind(ipHash + ':poll').first();
    if (row && now - Number(row.window_start) < 45000) {
      return json({
        error: 'rate_limited',
        message: 'Fast mode allows one image every 45 seconds.',
        retry_after: Math.ceil((45000 - (now - Number(row.window_start))) / 1000),
      }, 429);
    }
    await env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1`)
      .bind(ipHash + ':poll', now).run();
  }

  // Audit (best-effort; never blocks generation). C.6.4 raw-text retention policy.
  const raw = mode === 'adult' ? env.AUDIT_RAW_TEXT === 'on' : true;
  const ttlDays = mode === 'adult' ? 30 : 90;
  const model = provider === 'pollinations'
    ? 'sana'
    : ((await env.KV.get('horde_models:' + (mode === 'adult' ? 'nsfw' : 'quality'), 'json')) ||
       (mode === 'adult' ? HORDE_MODELS.nsfw[0] : HORDE_MODELS.quality[0]));
  try {
    await env.DB.prepare(
      `INSERT INTO generations
       (id, created_at, mode, provider, model, prompt_hash, prompt_text, negative_prompt, seed,
        nsfw, consent, ip_hash, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id, new Date(now).toISOString(), mode, provider,
      Array.isArray(model) ? model[0] : model,
      await sha256(prompt),
      raw ? prompt : null,
      String(b.negative_prompt || '') + (mode === 'adult' ? ', ' + NEGATIVE_SAFETY : ''),
      seed,
      mode === 'adult' ? 1 : 0,
      b.consent === false ? 0 : 1,
      ipHash,
      'pending',
      new Date(now + ttlDays * 864e5).toISOString(),
    ).run();
  } catch { /* log-only */ }

  if (provider === 'pollinations') {
    const [w, h] = pickArea(AREA, b.aspect, b.width, b.height, 256, 768, 768);
    const q = new URLSearchParams({
      width: String(w), height: String(h), seed: String(seed),
      safe: mode === 'safe' ? 'true' : 'false',             // documented params (E.1)
    });
    if ((await env.KV.get('flag:poll_extras')) !== 'off') {  // live-accepted but undocumented; kill-switch in KV
      q.set('model', 'sana'); q.set('nologo', 'true'); q.set('private', 'true');
    }
    return json({ provider: 'pollinations', type: 'image', id, seed, width: w, height: h,
      url: `${POLL}/prompt/${encodeURIComponent(prompt)}?${q}` });
  }

  // AI Horde — Quality / NSFW path. r2:false → base64 webp (FIX vs v1: r2 URLs expire in 30 min, E.1)
  const models = (Array.isArray(b.models) && b.models.length ? b.models : null)
    || (await env.KV.get('horde_models:' + (mode === 'adult' ? 'nsfw' : 'quality'), 'json'))
    || (mode === 'adult' ? HORDE_MODELS.nsfw : HORDE_MODELS.quality);
  const [hw, hh] = pickArea(HORDE_AREA, b.aspect, b.width, b.height, 512, 1024, 1024);
  const payload = {
    prompt: prompt + (mode === 'adult' ? ' ### ' + NEGATIVE_SAFETY : ''),
    params: {
      width: hw, height: hh,
      steps: clamp(b.steps, 10, 50, 25), cfg_scale: 7.5,
      sampler_name: 'k_euler_a', karras: true, seed, n: 1,
    },
    nsfw: mode === 'adult', censor_nsfw: false, replacement_filter: false,
    models, r2: false, shared: false,
  };
  // img2img / inpainting / outpainting (V1) — consent-gated upstream (C.4)
  if (b.source_image) {
    Object.assign(payload, {
      source_image: b.source_image,                          // base64 webp
      source_processing: ['img2img', 'inpainting', 'outpainting'].includes(b.source_processing)
        ? b.source_processing : 'img2img',
      denoising_strength: clamp(b.denoising, 0.1, 0.9, 0.4),
    });
  }
  if (b.source_mask) payload.source_mask = b.source_mask;

  // BYOK (E.5): user key used for this call only — never logged, never persisted.
  const userKey = request.headers.get('x-horde-key');
  const key = /^[\w-]{6,64}$/.test(userKey || '') ? userKey : (env.AI_HORDE_KEY || '0000000000');

  const res = await fetch(`${HORDE}/generate/async`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: key, 'Client-Agent': 'SBAIStudio:1.0:api' },
    body: JSON.stringify(payload),
  });
  if (res.status === 429) {
    return json({
      error: 'horde_busy',
      message: 'The anonymous AI Horde queue is busy (shared pool). Retry shortly, or add a free Horde key in Settings.',
    }, 429);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: data.message || 'AI Horde rejected the request' }, 502);
  return json({ provider: 'horde', type: 'job', id: data.id, seed, audit_id: id }, 202);
}
