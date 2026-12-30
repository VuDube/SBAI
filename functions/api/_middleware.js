// Pages Functions middleware for /api/*.
// 1. Gates /api/admin/* behind the X-Admin-Token header (cron + operator only).
// 2. Sets security headers on every Function response.
//    FIX vs v1 brief: Pages `_headers` applies to static assets only — Function
//    responses must set their own headers in code.
import { json } from '../lib/http.js';

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/admin/') &&
      request.headers.get('x-admin-token') !== env.ADMIN_TOKEN) {
    return json({ error: 'unauthorized' }, 401);
  }
  const res = await next();
  const h = new Headers(res.headers);
  h.set('Cache-Control', 'no-store');   // C.6.3 — nothing under /api is cached anywhere
  h.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, { status: res.status, headers: h });
}
