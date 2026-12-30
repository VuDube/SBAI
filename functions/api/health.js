// GET /api/health — live provider probes (public, read-only; never writes KV).
// KV cron status comes from POST /api/admin/health (M.1, cron-only writes — KV budget 1k/day).
import { json } from '../lib/http.js';

export async function onRequestGet({ request, env }) {
  const out = {};
  out.pollinations = await Promise.race([
    fetch('https://image.pollinations.ai/prompt/healthcheck?width=64&height=64&safe=true&seed=1')
      .then((r) => (r.ok ? 'ok' : 'degraded')).catch(() => 'down'),
    new Promise((r) => setTimeout(() => r('down'), 4000)),
  ]);
  out.horde = await fetch('https://stablehorde.net/api/v2/status/heartbeat', {
    headers: { 'Client-Agent': 'SBAIStudio:1.0:api' },
  }).then((r) => (r.ok ? 'ok' : 'degraded')).catch(() => 'down');
  out.cron_status = (await env.KV.get('provider_status', 'json')) || null;
  return json(out);
}
