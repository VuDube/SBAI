// GET /api/video-status?space=&fn=&event_id= — drain the Space SSE stream server-side
// (I/O wait is free against the 10 ms CPU budget) and return the final JSON (V1).
import { json } from '../lib/http.js';

export async function onRequestGet({ request }) {
  const { space, fn, event_id } = Object.fromEntries(new URL(request.url).searchParams);
  if (!space || !fn || !event_id) return json({ error: 'space, fn, event_id required' }, 400);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(space) || !/^\/[\w/.-]+$/.test(fn) || !/^[\w-]+$/.test(event_id)) {
    return json({ error: 'bad parameters' }, 400);
  }
  const base = `https://${space.replace('/', '-').toLowerCase()}.hf.space`;
  const res = await fetch(`${base}/gradio_api/call${fn}/${event_id}`);
  const text = await res.text();
  // SSE frames: "event: generating|complete|error" + "data: [...]" lines
  const block = text.split('\n\n').find((b) => /event: (complete|error)/.test(b));
  if (!block) return json({ finished: false });
  const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
  const ok = /event: complete/.test(block);
  let data = null;
  if (dataLine) { try { data = JSON.parse(dataLine.slice(5).trim()); } catch { data = dataLine.slice(5).trim(); } }
  return json({ finished: true, ok, data });
}
