// SBAI Studio — app core. Vanilla ES module, CSP-safe (no inline JS, no eval).
// Contracts: /api/generate, /api/horde-status, /api/proxy, /api/config, /api/takedown (see README).
// Media lives ONLY in IndexedDB on this device (C.6.2 hosting boundary).

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- tiny helpers ----------
function el(tag, attrs = {}, text = '') {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  if (text) n.textContent = text;
  return n;
}
function toast(msg, err = false) {
  const t = el('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
function showModal(id) { $(id).classList.remove('hidden'); }
function hideModal(id) { $(id).classList.add('hidden'); }
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function base64ToBlob(b64, type = 'image/webp') {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
const blobToDataURL = (blob) => new Promise((res) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.readAsDataURL(blob);
});

// ---------- IndexedDB ----------
function openDB() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open('sbai-studio', 1);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('personas')) db.createObjectStore('personas', { keyPath: 'id' });
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
const dbTx = async (store, mode, fn) => {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode);
    const rq = fn(tx.objectStore(store));
    tx.oncomplete = () => res(rq && rq.result);
    tx.onerror = () => rej(tx.error);
  });
};
const dbPut = (store, v) => dbTx(store, 'readwrite', (s) => s.put(v));
const dbDel = (store, k) => dbTx(store, 'readwrite', (s) => s.delete(k));
const dbAll = (store) => dbTx(store, 'readonly', (s) => s.getAll());
const dbClear = (store) => dbTx(store, 'readwrite', (s) => s.clear());

// ---------- settings ----------
const DEFAULTS = { mode: 'safe', adultAttested: false, jurisdiction: '', hordeKey: '', autoFallback: true };
const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('sbai-settings') || '{}') };
const saveSettings = () => localStorage.setItem('sbai-settings', JSON.stringify(settings));

let cfg = { modes: { adult: false }, flags: {}, models: null };
let blocklist = null;
let activePersona = null;

// ---------- API ----------
async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body) headers['content-type'] = 'application/json';
  if (settings.hordeKey) headers['x-horde-key'] = settings.hordeKey;
  const res = await fetch(path, { ...opts, headers });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok && !data.error) data.error = 'Request failed (' + res.status + ')';
  return { ok: res.ok, status: res.status, data };
}

// ---------- navigation ----------
const VIEWS = ['create', 'gallery', 'personas', 'settings', 'takedown'];
function nav(name) {
  for (const v of VIEWS) $('view-' + v).classList.toggle('hidden', v !== name);
  for (const b of document.querySelectorAll('.navbtn')) {
    b.classList.toggle('active', b.dataset.nav === (name === 'takedown' ? 'settings' : name));
  }
  if (name === 'gallery') renderGallery();
  if (name === 'personas') renderPersonas();
  if (name === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll('.navbtn')) {
  b.addEventListener('click', () => nav(b.dataset.nav));
}
$('goto-takedown').addEventListener('click', () => nav('takedown'));

// ---------- mode toggle (C.2) ----------
function setMode(mode) {
  settings.mode = mode; saveSettings();
  $('mode-clean').classList.toggle('active', mode === 'safe');
  $('mode-adult').classList.toggle('active', mode === 'adult');
}
$('mode-clean').addEventListener('click', () => setMode('safe'));
$('mode-adult').addEventListener('click', () => {
  if (settings.mode === 'adult') { setMode('safe'); return; }
  if (!cfg.modes?.adult) { toast('Adult mode is not enabled on this deployment (operator Decision 1)', true); return; }
  if (settings.adultAttested) { setMode('adult'); return; }
  $('att-1').checked = false; $('att-2').checked = false;
  showModal('modal-adult');
});
$('att-cancel').addEventListener('click', () => hideModal('modal-adult'));
$('att-confirm').addEventListener('click', () => {
  if (!$('att-1').checked || !$('att-2').checked) { toast('Both confirmations are required', true); return; }
  settings.adultAttested = true; saveSettings();
  setMode('adult'); hideModal('modal-adult');
  toast('Adult mode enabled for this session of the app');
});

// ---------- age gate (first run) ----------
$('age-confirm').addEventListener('click', () => {
  settings.jurisdiction = $('jurisdiction').value.trim().slice(0, 80);
  settings.adult_attested_at = new Date().toISOString();
  saveSettings(); hideModal('modal-age');
});
$('age-exit').addEventListener('click', () => {
  document.body.innerHTML = '';
  document.body.appendChild(el('p', { style: 'padding:40px;text-align:center;color:#9a9a9a' },
    'This studio is for adults only. Take care.'));
});

// ---------- chips ----------
function chipGroup(id, attr, cb) {
  const group = $(id);
  group.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    for (const c of group.querySelectorAll('.chip')) c.classList.remove('active');
    btn.classList.add('active');
    cb(btn.dataset[attr]);
  });
}
let styleKey = 'photoreal', aspect = '1:1', provider = 'auto';
chipGroup('style-chips', 'style', (v) => { styleKey = v; });
chipGroup('aspect-chips', 'aspect', (v) => { aspect = v; });
chipGroup('provider-chips', 'provider', (v) => { provider = v; });

const STYLE_SUFFIX = {
  photoreal: 'photorealistic, editorial lighting, 85mm, shallow depth of field, high detail',
  cinematic: 'cinematic still, dramatic lighting, film grain, high detail',
  anime: 'anime illustration, clean lineart, vibrant, high detail',
  illustrative: 'digital illustration, painterly, high detail',
};
const CLEAN_TAGS = 'fully clothed, tasteful';   // book Appendix C clean-funnel template

$('advanced-toggle').addEventListener('click', () => {
  $('advanced').classList.toggle('hidden');
});
$('steps').addEventListener('input', () => { $('steps-val').textContent = $('steps').value; });

// ---------- client-side firewall pre-check (server is authoritative) ----------
function preScreen(prompt) {
  if (!blocklist) return null;
  const p = prompt.toLowerCase();
  const t1 = new RegExp(`\\b(${blocklist.tier1_words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i');
  const t1age = new RegExp(blocklist.tier1_age, 'i');
  if (t1.test(p) || t1age.test(p)) return { tier: 1, message: 'Blocked: prompts involving minors or age-ambiguous subjects are not permitted in any mode.' };
  if (new RegExp(blocklist.tier2, 'i').test(p)) return { tier: 2, message: 'Blocked: real-person likeness, deepfakes and non-consensual imagery are not permitted.' };
  if (settings.mode === 'safe' && new RegExp(blocklist.tier3, 'i').test(p)) {
    return { tier: 3, message: 'Clean mode blocks adult terms. Adult mode (18+) requires attestation.' };
  }
  return null;
}
$('prompt').addEventListener('input', () => {
  const hit = preScreen($('prompt').value);
  $('firewall-hint').textContent = hit ? hit.message : '';
});

// ---------- generation ----------
let busy = false, cancelFlag = false, lastBlob = null, lastMeta = null;

function setProgress(state, eta, show = true) {
  $('progress-card').classList.toggle('hidden', !show);
  $('progress-state').textContent = state || '';
  $('progress-eta').textContent = eta || '';
}
function showResult(blob, meta) {
  lastBlob = blob; lastMeta = meta;
  const url = URL.createObjectURL(blob);
  $('result-img').src = url;
  $('result-img').onload = () => URL.revokeObjectURL($('result-img').dataset.prev || '');
  $('result-img').dataset.prev = url;
  $('result-meta').textContent =
    `${meta.provider === 'pollinations' ? 'Fast' : 'Quality (queue)'} · seed ${meta.seed}${meta.censored ? ' · worker-flagged' : ''}`;
  $('result-card').classList.remove('hidden');
  $('result-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function generateOnce(req) {
  const { ok, status, data } = await api('/api/generate', {
    method: 'POST',
    body: JSON.stringify({ ...req, consent: req.mode === 'adult' ? true : undefined }),
  });
  if (!ok) return { status, data };
  if (data.type === 'image') {
    // Same-origin transient transit (CSP connect-src 'self'); bytes are NOT persisted server-side.
    const res = await fetch('/api/proxy?url=' + encodeURIComponent(data.url));
    if (!res.ok) throw new Error('Image transit failed (' + res.status + ')');
    return { status, data, blob: await res.blob() };
  }
  // Horde job — poll with adaptive backoff (~20 min ceiling), honest queue UX (G5).
  const t0 = Date.now();
  for (let t = 0, delay = 5000; t < 80; t++, delay = t < 6 ? 5000 : 15000) {
    if (cancelFlag) return { status, data, cancelled: true };
    await sleep(delay);
    const s = await api('/api/horde-status?id=' + encodeURIComponent(data.id));
    if (s.data.finished) {
      const g = (s.data.generations || [])[0];
      if (!g || !g.img) throw new Error('No generation returned');
      return { status, data, blob: base64ToBlob(g.img), censored: g.censored, seed: g.seed };
    }
    setProgress('In the Quality queue…',
      `position ${s.data.queue_position ?? '—'} · est. ${s.data.wait_time ? Math.round(s.data.wait_time / 60) + ' min' : '—'}`);
    if (Date.now() - t0 > 20 * 60 * 1000) throw new Error('Timed out in queue — the job may still finish; try again with the same seed.');
  }
  throw new Error('Timed out in queue');
}

async function startGenerate(req, attempt = 0) {
  busy = true; cancelFlag = false;
  $('generate').disabled = true;
  setProgress(attempt === 0 ? 'Starting…' : 'Countdown…', '');
  $('result-card').classList.add('hidden');
  try {
    const r = await generateOnce(req);
    if (r.cancelled) { toast('Cancelled'); return; }

    if (r.status === 422) { toast(r.data.error, true); return; }
    if (r.status === 403) { toast(r.data.error, true); return; }
    if (r.status === 429) {
      const wait = (r.data.retry_after || 45) + 1;
      const auto = settings.mode === 'safe' && settings.autoFallback && req.provider !== 'horde';
      const next = auto ? 'horde' : req.provider === 'pollinations' ? 'pollinations' : undefined;
      setProgress('Rate limited — waiting ' + wait + ' s', auto ? 'then continuing in Quality (queue)' : 'then retrying');
      for (let s = wait; s > 0; s--) { $('progress-eta').textContent = s + ' s'; if (cancelFlag) return; await sleep(1000); }
      if (next === undefined) { toast('Still rate limited — try again shortly', true); return; }
      return startGenerate({ ...req, provider: next, ...(auto ? {} : {}) }, attempt + 1);
    }
    if (r.status === 429 || r.data.error === 'horde_busy') { toast(r.data.message, true); return; }
    if (!r.blob) { toast(r.data.error || 'Generation failed', true); return; }

    const meta = {
      id: r.data.id || crypto.randomUUID(),
      provider: r.data.provider, model: r.data.model || null,
      seed: r.data.seed ?? r.seed, mode: req.mode,
      promptHash: await sha256(req.prompt), createdAt: new Date().toISOString(),
      disclosure: 'AI-generated', style: styleKey, aspect,
    };
    await dbPut('media', { id: meta.id, blob: r.blob, meta });
    if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch { /* ignore */ } }
    showResult(r.blob, meta);
    toast('Saved to gallery (this device only)');
  } catch (e) {
    toast(e.message || 'Generation failed', true);
  } finally {
    busy = false; $('generate').disabled = false; setProgress('', '', false);
  }
}

$('cancel').addEventListener('click', () => { cancelFlag = true; });

$('generate').addEventListener('click', () => {
  if (busy) return;
  if (!localStorage.getItem('sbai-honest')) { showModal('modal-honest'); return; }
  runGenerate();
});
$('honest-ok').addEventListener('click', () => {
  localStorage.setItem('sbai-honest', '1'); hideModal('modal-honest'); runGenerate();
});

function runGenerate() {
  const raw = $('prompt').value.trim();
  if (!raw) { toast('Describe the scene first', true); return; }
  const hit = preScreen(raw);
  if (hit) { toast(hit.message, true); return; }

  let prompt = raw + ', ' + STYLE_SUFFIX[styleKey];
  if (settings.mode === 'safe') prompt += ', ' + CLEAN_TAGS;

  let seed = $('seed').value === '' ? undefined : Number($('seed').value);
  if (seed === undefined && activePersona?.seedLock !== undefined && activePersona.seedLock !== '') {
    seed = Number(activePersona.seedLock);
    toast('Using persona seed lock ' + seed);
  }
  if (seed !== undefined && (!Number.isFinite(seed) || seed < 0)) { toast('Seed must be a positive number', true); return; }

  startGenerate({
    prompt, mode: settings.mode, provider,
    aspect, steps: Number($('steps').value), seed,
    negative_prompt: $('negative').value.trim() || undefined,
  });
}

// ---------- result actions ----------
function fileName(meta) {
  const ext = lastBlob && lastBlob.type === 'image/png' ? 'png' : 'webp';
  return 'ai-generated-' + (meta?.id || Date.now()) + '.' + ext;   // C.4 disclosure prefix
}
$('dl').addEventListener('click', () => {
  if (!lastBlob) return;
  const a = el('a', { href: URL.createObjectURL(lastBlob), download: fileName(lastMeta) });
  a.click(); URL.revokeObjectURL(a.href);
});
$('caption').addEventListener('click', async () => {
  if (!lastMeta) return;
  const head = activePersona ? activePersona.name + ' — ' : '';
  const caption = `${head}AI-generated persona content. #AI #AIgenerated`;
  try { await navigator.clipboard.writeText(caption); toast('Caption copied'); }
  catch { toast('Copy failed — clipboard unavailable', true); }
});
$('regen').addEventListener('click', () => {
  if (busy) return;
  $('seed').value = '';
  runGenerate();
});

// ---------- gallery ----------
let objectUrls = [];
async function renderGallery() {
  const items = (await dbAll('media')).sort((a, b) => (b.meta.createdAt || '').localeCompare(a.meta.createdAt || ''));
  $('gallery-empty').classList.toggle('hidden', items.length > 0);
  const grid = $('gallery-grid');
  grid.replaceChildren();
  for (const u of objectUrls) URL.revokeObjectURL(u);
  objectUrls = [];
  for (const item of items) {
    const url = URL.createObjectURL(item.blob);
    objectUrls.push(url);
    const img = el('img', { src: url, alt: 'gallery item', loading: 'lazy' });
    img.addEventListener('click', () => showMediaDetail(item, url));
    grid.appendChild(img);
  }
}
function showMediaDetail(item, url) {
  const old = $('media-detail'); if (old) old.remove();
  const m = item.meta;
  const card = el('div', { class: 'card', id: 'media-detail' });
  const img = el('img', { src: url, alt: 'selected', style: 'width:100%;border-radius:12px' });
  const meta = el('div', { class: 'muted' },
    `${m.provider === 'pollinations' ? 'Fast' : 'Quality (queue)'} · seed ${m.seed} · ${m.mode === 'adult' ? 'Adult 18+' : 'Clean'} · ${m.createdAt}`);
  const row = el('div', { class: 'row' });
  row.appendChild(el('button', {
    class: 'ghost', type: 'button',
    onclick: () => {
      const a = el('a', { href: url, download: 'ai-generated-' + m.id + '.webp' });
      a.click();
    },
  }, 'Download'));
  row.appendChild(el('button', {
    class: 'ghost', type: 'button',
    onclick: async () => {
      try { await navigator.clipboard.writeText('AI-generated persona content. #AI #AIgenerated'); toast('Caption copied'); }
      catch { toast('Copy failed', true); }
    },
  }, 'Copy caption'));
  row.appendChild(el('button', {
    class: 'ghost danger', type: 'button',
    onclick: async () => { await dbDel('media', m.id); card.remove(); renderGallery(); toast('Deleted'); },
  }, 'Delete'));
  card.append(img, meta, row);
  $('view-gallery').appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
$('gal-export').addEventListener('click', exportGallery);
$('export-all').addEventListener('click', exportGallery);
async function exportGallery() {
  const items = await dbAll('media');
  if (!items.length) { toast('Gallery is empty', true); return; }
  const payload = { version: 1, exported_at: new Date().toISOString(), app: 'sbai-studio',
    items: await Promise.all(items.map(async (i) => ({ id: i.id, meta: i.meta, dataUrl: await blobToDataURL(i.blob) }))) };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'sbai-gallery-export.json' });
  a.click(); URL.revokeObjectURL(a.href);
}
$('gal-import').addEventListener('click', () => $('gal-file').click());
$('gal-file').addEventListener('change', async () => {
  const f = $('gal-file').files[0];
  if (!f) return;
  try {
    const payload = JSON.parse(await f.text());
    if (payload.app !== 'sbai-studio' || !Array.isArray(payload.items)) throw new Error('bad file');
    for (const it of payload.items) {
      const blob = await (await fetch(it.dataUrl)).blob();
      await dbPut('media', { id: it.id || crypto.randomUUID(), blob, meta: it.meta || {} });
    }
    toast('Imported ' + payload.items.length + ' items');
    renderGallery();
  } catch (e) { toast('Import failed: ' + e.message, true); }
  $('gal-file').value = '';
});

// ---------- personas ----------
async function renderPersonas() {
  const items = await dbAll('personas');
  $('personas-empty').classList.toggle('hidden', items.length > 0);
  const list = $('persona-list');
  list.replaceChildren();
  for (const p of items) {
    const card = el('div', { class: 'persona' });
    card.appendChild(el('div', {}, `${p.name} · ${p.age}`));
    card.appendChild(el('div', { class: 'muted' }, [p.tags, p.seedLock !== '' && p.seedLock !== undefined ? 'seed ' + p.seedLock : null, p.bounds]
      .filter(Boolean).join(' · ') || '—'));
    const row = el('div', { class: 'row' });
    row.appendChild(el('button', {
      class: 'ghost', type: 'button',
      onclick: () => { activePersona = p; toast('Active persona: ' + p.name); },
    }, activePersona?.id === p.id ? 'Active ✓' : 'Use'));
    row.appendChild(el('button', { class: 'ghost', type: 'button', onclick: () => openPersonaEditor(p) }, 'Edit'));
    row.appendChild(el('button', {
      class: 'ghost danger', type: 'button',
      onclick: async () => {
        await dbDel('personas', p.id);
        if (activePersona?.id === p.id) activePersona = null;
        renderPersonas();
      },
    }, 'Delete'));
    card.appendChild(row);
    list.appendChild(card);
  }
}
let editingPersona = null;
function openPersonaEditor(p = null) {
  editingPersona = p;
  $('persona-title').textContent = p ? 'Edit persona' : 'Add persona';
  $('p-name').value = p?.name || '';
  $('p-age').value = p?.age || '';
  $('p-tags').value = p?.tags || '';
  $('p-seed').value = p?.seedLock ?? '';
  $('p-bounds').value = p?.bounds || '';
  showModal('modal-persona');
}
$('persona-add').addEventListener('click', () => openPersonaEditor());
$('p-cancel').addEventListener('click', () => hideModal('modal-persona'));
$('p-save').addEventListener('click', async () => {
  const name = $('p-name').value.trim().slice(0, 60);
  const age = Number($('p-age').value);
  if (!name) { toast('Name required', true); return; }
  if (!Number.isInteger(age) || age < 18) { toast('Persona must be a fictional adult (18+)', true); return; }   // Non-Negotiable 1
  const persona = {
    id: editingPersona?.id || crypto.randomUUID(),
    name, age,
    tags: $('p-tags').value.trim().slice(0, 200),
    seedLock: $('p-seed').value === '' ? '' : Number($('p-seed').value),
    bounds: $('p-bounds').value.trim().slice(0, 300),
  };
  await dbPut('personas', persona);
  if (!activePersona) activePersona = persona;
  hideModal('modal-persona');
  renderPersonas();
  toast('Persona saved');
});

// ---------- settings ----------
async function renderSettings() {
  $('horde-key').value = settings.hordeKey || '';
  $('auto-fallback').checked = settings.autoFallback !== false;
}
$('horde-key').addEventListener('change', () => {
  settings.hordeKey = $('horde-key').value.trim();
  saveSettings();
  toast(settings.hordeKey ? 'Horde key saved on this device' : 'Horde key cleared');
});
$('auto-fallback').addEventListener('change', () => {
  settings.autoFallback = $('auto-fallback').checked;
  saveSettings();
});
$('delete-all').addEventListener('click', async () => {
  if (!confirm('Delete ALL gallery media, personas and settings on this device?')) return;
  await dbClear('media'); await dbClear('personas');
  localStorage.clear();
  location.reload();
});

// ---------- takedown (C.5) ----------
$('td-submit').addEventListener('click', async () => {
  const body = {
    email: $('td-email').value.trim(),
    target_ref: $('td-ref').value.trim(),
    description: $('td-desc').value.trim(),
    website: $('td-website').value,             // honeypot
  };
  if (!body.target_ref) { toast('Describe what should be removed', true); return; }
  $('td-submit').disabled = true;
  const { ok, data } = await api('/api/takedown', { method: 'POST', body: JSON.stringify(body) });
  $('td-submit').disabled = false;
  $('td-result').textContent = ok
    ? 'Report received — ID ' + data.id + ' · 48-hour clock started (due ' + data.due_at + ').'
    : (data.message || data.error || 'Submit failed');
  if (ok) { $('td-ref').value = ''; $('td-desc').value = ''; }
});

// ---------- PWA ----------
let deferredPrompt = null;
const visits = (Number(localStorage.getItem('sbai-visits')) || 0) + 1;
localStorage.setItem('sbai-visits', String(visits));
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (visits >= 2) {           // install banner after 2nd visit (D.5)
    $('install-btn').classList.remove('hidden');
    $('install-hint').textContent = 'One tap to install SBAI Studio on this device.';
  }
});
$('install-btn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('install-btn').classList.add('hidden');
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ---------- boot ----------
(async function boot() {
  const [{ ok, data }, bl] = await Promise.all([
    api('/api/config'),
    fetch('/blocklist.json').then((r) => r.json()).catch(() => null),
  ]);
  if (ok) cfg = { modes: { adult: false }, flags: {}, ...data };
  blocklist = bl;

  if (!settings.adult_attested_at) showModal('modal-age');
  setMode(settings.mode === 'adult' && settings.adultAttested && cfg.modes?.adult ? 'adult' : 'safe');

  if (visits === 1) {
    toast('Welcome — Clean mode is the default. Adults only (18+).');
  }
})();
