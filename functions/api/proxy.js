// GET /api/proxy?url=… — transient same-origin transit for generated images.
// Why: the CSP sets connect-src 'self' (all generation traffic stays same-origin), so the browser
// cannot fetch() the Pollinations URL directly; and cross-origin canvas export would be tainted.
// This proxy streams the bytes through with NO persistence and no-store (C.6.3 — hosting boundary).
import { json } from '../lib/http.js';

const ALLOWED = /^https:\/\/image\.pollinations\.ai\/prompt\/[\w\-.%~]+(\?.*)?$/;

export async function onRequestGet({ request }) {
  const target = new URL(request.url).searchParams.get('url');
  if (!target || !ALLOWED.test(target)) return json({ error: 'url not allowed' }, 400);
  const res = await fetch(target, {
    headers: { 'user-agent': 'SBAIStudio:1.0:proxy' },
  });
  if (!res.ok || !String(res.headers.get('content-type') || '').startsWith('image/')) {
    return json({ error: 'upstream error' }, 502);
  }
  return new Response(res.body, {
    status: 200,
    headers: {
      'content-type': res.headers.get('content-type') || 'image/jpeg',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
