// POST /api/video — start an HF Space (ZeroGPU) video job via the Gradio HTTP API (V1).
// Pattern verified (E.1/E.2): GET /gradio_api/info → named_endpoints;
// POST /gradio_api/call/{fn} {"data":[…]} → {event_id}; result polled via /api/video-status.
import { json } from '../lib/http.js';

export async function onRequestPost({ request, env }) {
  const b = await request.json().catch(() => ({}));
  const cfg = (await env.KV.get('config', 'json')) || {};
  const sp = b.space || (cfg.video && cfg.video.space);
  if (!b.prompt || !sp) return json({ error: 'prompt and space required' }, 400);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(sp)) return json({ error: 'bad space id' }, 400);

  const base = `https://${sp.replace('/', '-').toLowerCase()}.hf.space`;
  const info = await fetch(`${base}/gradio_api/info`).then((r) => r.json()).catch(() => null);
  const eps = Object.keys((info && info.named_endpoints) || {});
  if (!eps.length) return json({ error: 'Space API not discoverable — check /api/health' }, 502);
  const fn = eps.find((e) => /generate|infer|video|predict/i.test(e)) || eps[0];

  const s = await fetch(`${base}/gradio_api/call${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: b.image ? [b.prompt, b.image] : [b.prompt] }),
  }).then((r) => r.json());

  if (!s.event_id) return json({ error: 'Space did not return event_id' }, 502);
  return json({
    provider: 'hf-space', type: 'video-job', event_id: s.event_id, space: sp, fn,
    quota_note: (cfg.video && cfg.video.quota_note) ||
      'Video uses a free daily quota (2 min/day anonymous, 5 min/day with a free HF account). One clip at a time.',
  }, 202);
}
