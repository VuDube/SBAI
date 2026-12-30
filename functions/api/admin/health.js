// POST /api/admin/health — cron target (M.1): live probes + KV write (cron-only KV writer)
// + retention sweep (C.6.4: expires_at enforcement).
import { json } from '../../lib/http.js';

export async function onRequestPost({ env }) {
  const out = {};
  out.pollinations = await Promise.race([
    fetch('https://image.pollinations.ai/prompt/healthcheck?width=64&height=64&safe=true&seed=1')
      .then((r) => (r.ok ? 'ok' : 'degraded')).catch(() => 'down'),
    new Promise((r) => setTimeout(() => r('down'), 4000)),
  ]);
  out.horde = await fetch('https://stablehorde.net/api/v2/status/heartbeat', {
    headers: { 'Client-Agent': 'SBAIStudio:1.0:health' },
  }).then((r) => (r.ok ? 'ok' : 'degraded')).catch(() => 'down');
  out.checked_at = new Date().toISOString();

  await env.KV.put('provider_status', JSON.stringify(out));

  try {
    await env.DB.prepare('DELETE FROM generations WHERE expires_at IS NOT NULL AND expires_at < ?')
      .bind(out.checked_at).run();
  } catch { /* strict-book mode has no D1 */ }

  return json(out);
}
