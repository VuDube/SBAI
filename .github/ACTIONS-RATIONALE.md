# GitHub Actions usage rationale (Boundary compliance)

This repo runs five scheduled/event workflows. GitHub's Terms for Additional
Products and Features restrict Actions to activities related to "the production,
testing, deployment, or publication of the software project associated with the
repository", and prohibit disproportionate server burden and CDN/serverless use.
This document records why each workflow is compliant, and the content boundary.

## Content boundary (hard rule)

No NSFW prompts, media, fixtures, or logs ever enter this repository, CI, or
workflow artifacts. GitHub's sexually-obscene-content policy bars pornographic
content and graphic sexual depictions — including computer-generated images and
text. The fixture strings used in `tests/firewall.test.mjs` are blocklist terms
(like words in a spam filter) in a safety-testing context — they are not erotic
content, and they exist to prove the firewall blocks such requests.

The repo also complies with the synthetic-media / AI-tools policy by
construction: tools for sexual material involving minors or non-consensual
imagery of real people are prohibited — and this project hard-blocks both
categories in every mode (`functions/lib/firewall.js`, tier 1 and tier 2).

## Per-workflow rationale

| Workflow | Schedule | Why it is repo-related, low-burden, and not a "service" |
|---|---|---|
| `provider-health.yml` | 6-hourly | Tests the project's own integration contracts (its providers, its deployed endpoint). Seconds-long; writes status to the project's KV. |
| `policy-watch.yml` | weekly | Maintains the project's own policy snapshots (docs the app depends on). Seconds-long. |
| `takedown-clock.yml` | 6-hourly | Operates the project's own takedown feature (48 h clock reminders). One small POST; IDs only. |
| `model-catalog.yml` | daily | Builds the project's own static `public/models.json`. One commit/day. |
| `firewall-regression.yml` | on relevant paths | Standard project CI test (safety regression suite). |

No user request traffic is proxied through Actions; no media is processed,
stored, or served by CI. If even this tying is judged insufficient, the
takedown-clock can move to a free Cloudflare Worker cron trigger (5/day) as a
separate one-file project — the app's `/api/admin/*` endpoints are transport-agnostic.

## Quota

Private repos: 2,000 Actions minutes/month (Free). This repo's four crons +
regression run ≈ 60–120 minutes/month.
