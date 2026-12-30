// POST /api/takedown — 48-hour clock intake (C.5, book Ch.7 + skill 13.6).
// Public form, no login. Honeypot + per-IP rate limit. Records IDs/timestamps only;
// the GitHub Issue carries NO media and NO prompt text (AUP boundary, Part M).
import { json, sha256 } from '../lib/http.js';

export async function onRequestPost({ request, env }) {
  const b = await request.json().catch(() => ({}));
  if (b.website) return json({ ok: true });                 // honeypot — silent drop

  const ref = String(b.target_ref || '').trim().slice(0, 500);
  if (!ref) return json({ error: 'target_ref required' }, 400);

  const ip = request.headers.get('cf-connecting-ip') || '0.0.0.0';
  const ipHash = await sha256(ip + (env.IP_SALT || 'no-salt'));
  const row = await env.DB.prepare('SELECT window_start FROM rate_limits WHERE key = ?')
    .bind(ipHash + ':takedown').first();
  const now = Date.now();
  if (row && now - Number(row.window_start) < 300000) {      // 1 per 5 minutes per IP
    return json({ error: 'rate_limited', message: 'Please wait a few minutes before submitting again.' }, 429);
  }
  await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1`)
    .bind(ipHash + ':takedown', now).run();

  const id = crypto.randomUUID();
  const createdAt = new Date(now).toISOString();
  const due = new Date(now + 48 * 36e5).toISOString();       // TAKE IT DOWN Act clock posture (C.5)

  await env.DB.prepare(
    `INSERT INTO takedowns (id, created_at, reporter_email, target_ref, description, status, due_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`)
    .bind(id, createdAt,
      String(b.email || '').trim().slice(0, 200),
      ref,
      String(b.description || '').slice(0, 2000),
      due)
    .run();

  if (env.GH_TOKEN && env.GITHUB_REPO) {
    await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.GH_TOKEN}`,
        'content-type': 'application/json',
        'user-agent': 'SBAI-Studio',
      },
      body: JSON.stringify({
        title: `[takedown ${id}] due ${due}`,
        body: `ID ${id}\nref ${ref}\nreceived ${createdAt}\ndue ${due} (48h clock)\n\n` +
              'No media or prompt text included (repo AUP boundary). See .github/ACTIONS-RATIONALE.md.',
        labels: ['takedown'],
      }),
    }).catch(() => {});
  }
  return json({ ok: true, id, due_at: due }, 201);
}
