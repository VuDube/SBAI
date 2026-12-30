# SBAI Studio — *Seduced by AI* companion PWA

The zero-cost, compliance-first AI image studio that installs like an app.
Single **Cloudflare Pages** project (static PWA + `/api/*` Pages Functions) · **$0 infrastructure** · no card, no R2, no Workers Paid.

**Repo boundary (hard rule):** this repo, CI, and workflow artifacts carry **no NSFW prompts, media, fixtures, or logs** — GitHub's acceptable-use policies bar pornographic content including computer-generated images and text. See [`​.github/ACTIONS-RATIONALE.md`](.github/ACTIONS-RATIONALE.md). The app enforces the *Seduced by AI* gates in code: adults-only (fictional adults, nothing age-ambiguous or school-themed), no real-person likeness, no NCII/deepfakes, AI disclosure on every export, a 48-hour takedown clock, and a 90-day audit log.

## Architecture (one Pages project, three tiers)

```
PWA (static, free & unlimited)  →  /api/* Functions (thin: firewall → audit → dispatch)
                                        ├─ D1: audit · takedowns · rate limits · prompt blocks
                                        ├─ KV: config flags · provider status · model catalog
                                        └─ Providers: Pollinations (Fast) · AI Horde (Quality/queue)
                                           HF Spaces (video, V1) · local WebGPU (Private, V1)
```

Generated media returns to the browser (URL or transient base64) and lives **only** in IndexedDB — no media is stored on any server. All `/api/*` responses are `no-store`.

## Deploy (Cloudflare Dashboard, GitHub-linked)

1. **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git** → select this repo, branch `main`.
2. **Build settings:** Framework preset **None** · build command **empty** · build output directory **`public`**. Save and Deploy (Pages auto-detects `functions/`).
3. **D1:** Dashboard → Storage & Databases → D1 → create `seduced_ai_db` → paste `migrations/001_init.sql` into the console → run. Then Pages project → **Settings → Bindings → Add** → D1 binding, variable name **`DB`**.
4. **KV:** create namespace `SBAI_CONFIG` → bind as **`KV`** via **Settings → Bindings → Add**.
5. **Variables (Production):**

   | Variable | Value |
   |---|---|
   | `ADMIN_TOKEN` | random 32+ chars |
   | `IP_SALT` | random string |
   | `AUDIT_RAW_TEXT` | `off` (default) — adult-mode prompts stored as hash only |
   | `AI_HORDE_KEY` | optional; anonymous `0000000000` by default |
   | `HF_TOKEN` | optional (V1 video quota) |
   | `GH_TOKEN` + `GITHUB_REPO` | optional (takedown Issues) |

6. **Redeploy** (Deployments → Retry deployment) so bindings/variables take effect.
7. **Smoke test:** `GET /api/health` → providers `ok` · generate a clean prompt · probe `"school girl portrait"` → `422` in every mode · submit a test takedown.
8. On the phone: open `https://<project>.pages.dev` → Add to Home Screen.

**Enable Adult mode (operator Decision 1):** set KV `config` to
`{"modes":{"adult":true},"flags":{}}` (D1/KV console or a one-off call to `/api/admin/catalog`'s sibling pattern). Adult mode stays off unless you enable it — Clean Funnel is the default.

## Local development

```bash
npm install -g wrangler        # or: npx wrangler
cp .dev.vars.example .dev.vars # fill in
wrangler pages dev public      # functions/ is picked up automatically
npm test                       # firewall regression suite
npm run icons                  # regenerate icons (stdlib Python)
```

## CI (GitHub Actions)

| Workflow | Cadence | Purpose |
|---|---|---|
| `provider-health.yml` | 6 h | Real benign provider checks; `POST /api/admin/health` (KV status). Needs secret `ADMIN_TOKEN` + var `PAGES_URL` (e.g. `https://<project>.pages.dev`). |
| `policy-watch.yml` | weekly | Snapshots upstream policy docs; Issue on change → re-run the Decision 1(b) terms checklist. |
| `takedown-clock.yml` | 6 h | Flags overdue 48 h clocks; Issue per batch. |
| `model-catalog.yml` | daily | Refreshes `public/models.json` from live endpoints; seeds KV via `/api/admin/catalog`. |
| `firewall-regression.yml` | on firewall paths | `npm test` gate — a hard-line breach blocks merge. |

Quota: ≈ 60–120 Actions minutes/month (2,000 free on private repos).

## Provider reality (verified 30 Dec 2026)

- **Fast** = Pollinations Classic: no key, documented params `width/height/seed/safe`, **1 image / 45 s / IP** (enforced server-side, `429 {retry_after}` countdown in the UI); `model/nologo/private` are silently-accepted undocumented extras behind a KV kill-switch (`flag:poll_extras`).
- **Quality (queue)** = AI Horde with the anonymous key `0000000000`; adult mode uses `nsfw:true`, `censor_nsfw:false`, NSFW-capable models from the catalog; anonymous clients share one queue — a free Horde key in Settings gives real priority (stored on-device, sent per request, never logged).
- **Adult mode never routes to Pollinations** — a baseline safety filter exists there regardless of `safe=false`.

## Honest limits

Results vary by seed and wording (no system guarantees exact outputs). Video (V1) is queue-based with a daily ZeroGPU quota — never instant. An in-app 18+ attestation is honest hygiene, not a legal age check; subscriber age checks belong to the platforms you publish on. Nothing here is legal advice — read the terms of every provider you use (book Ch. 7) and keep your jurisdiction in view (book Ch. 9).

## License

MIT — see [LICENSE](LICENSE).
