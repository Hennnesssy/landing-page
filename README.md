# NEON ARENA — gaming club landing page + lead backend

A landing page with a scroll-driven hero (keycaps flying out of a keyboard, 90 pre-rendered WebP frames on a `<canvas>`)
and a callback form. Requests are stored in SQLite and forwarded to Telegram, where admins press **Take** / **Done**.

```
Browser ──► nginx (web) ──► static files (Vite build)
               └── /api ──► Fastify (api) ──► SQLite  (volume /app/data)
                                  │  outbox table
                                  └── worker ──► Telegram Bot API ──► admin chat(s)
                                  ▲
        Telegram ── webhook (secret_token) ── button presses (Take / Done)
```

"NEON ARENA" and all prices/addresses are placeholders. The club name lives in `frontend/src/config.js` and `frontend/index.html`.

## Contents
0. [Live demo](#live-demo-static-no-backend) · 1. [Project structure](#project-structure) · 2. [Architecture](#architecture) · 3. [Prerequisites](#prerequisites)
4. [Telegram setup (BotFather, chat ID, webhook)](#telegram-setup) · 5. [Turnstile](#cloudflare-turnstile) · 6. [Environment variables](#environment-variables)
7. [Run locally](#run-locally) · 8. [Deploy on a VPS with HTTPS](#deploy-on-a-single-vps-with-https) · 9. [Backups](#backups-sqlite)
10. [Tests](#tests) · 11. [Regenerating frames](#regenerating-the-hero-frames) · 12. [Before going to production](#before-going-to-production)

## Live demo (static, no backend)
The frontend can be published as a static demo on **Vercel** or **GitHub Pages**. With `VITE_DEMO=true` the contact form is simulated in the browser (nothing is stored or sent), so no API, database or Telegram bot is needed.

- **GitHub Pages**: Settings → Pages → Source: *GitHub Actions*. [`pages.yml`](.github/workflows/pages.yml) builds and deploys on every push to `main` to `https://<user>.github.io/<repo>/`.
- **Vercel**: import the repo, no settings to change; [`vercel.json`](vercel.json) already sets the build command, output directory and `VITE_DEMO`.
- **Local check**: `cd frontend && VITE_DEMO=true npm run build && npm run preview`.

## Project structure
```
assets/keycaps.mp4            raw hero video (not shipped in any Docker image)
frontend/                     Vite + vanilla JS + GSAP/ScrollTrigger
  scripts/extract-frames.sh   ffmpeg -> public/frames/frame_001..090.webp
  src/hero/                   preload.js · canvas-sequence.js (cover, DPR, feathered edges) · hero.js (pin + scrub)
  src/form/                   contact-form.js · validation.js · api.js · turnstile.js
  src/styles/                 tokens.css (the "Night Neon" CSS variables) + base/hero/sections/form
  nginx/                      default.conf (gzip, cache, /api proxy) · security-headers.conf
backend/                      Node 22 + TypeScript + Fastify + Drizzle (SQLite)
  src/domain/                 Lead, Phone, TelegramUsername, status rules, typed errors
  src/application/            use cases + ports (interfaces)
  src/infrastructure/         config (zod), SQLite repos, Telegram client/notifier/worker, Turnstile, HMAC token
  src/interface/              Fastify routes, DTOs (zod), error handler, Telegram update handler
  src/main.ts                 composition root (the only place that wires everything together)
  drizzle/                    generated SQL migrations (run automatically on start)
  test/                       fakes, unit tests, HTTP tests, SQLite integration tests
docker-compose.yml            api + web (production-like)
docker-compose.override.yml   dev: hot reload (loaded automatically)
docker-compose.prod.yml       adds Caddy for HTTPS on a VPS
scripts/backup-db.sh          consistent SQLite backup from the Docker volume
.env.example                  every variable, documented
```

## Architecture
Dependencies point inward only: `interface → application → domain`, and `infrastructure` implements the application ports.

| Layer | Contains | Knows about |
|---|---|---|
| domain | `Lead`, `Phone` (E.164), `TelegramUsername`, `AppError` hierarchy | nothing |
| application | `CreateLead`, `UpdateLeadStatus`, `ProcessNotificationJob`, `PurgeOldLeads`; ports `LeadRepository`, `NotificationQueue`, `Notifier`, `CaptchaVerifier`, `FormTokenService`, `UnitOfWork`, `Clock` | domain |
| infrastructure | SQLite repositories, Telegram, Turnstile, config, logger | application, domain |
| interface | Fastify routes, DTOs, error handler, Telegram webhook handler | application, domain |

Request flow for `POST /api/leads`: rate limits → strict zod DTO → `CreateLead` (honeypot → signed form token + minimum fill time →
Turnstile → value objects → dedup/merge → **save lead + enqueue jobs in one transaction**) → `201`.
Telegram is never called inside the request, so a Telegram outage cannot fail it. A worker drains the outbox
(`notification_jobs` table), so jobs survive restarts and are retried with exponential backoff (honouring Telegram's `retry_after`).

Design notes:
- The same job always *renders the lead's current state* (edit the existing message or send the first one), so a status change
  during a retry never sends stale text, and pending jobs per chat are collapsed into one.
- Persistence ports are synchronous because SQLite is; that lets `UnitOfWork` be a real transaction with no interleaving.
- A repeat request with the same phone/username inside `DEDUP_WINDOW_MINUTES` is merged into the open lead (message appended,
  "Repeat requests merged: N" shown) and the existing Telegram message is edited — no new notification. If the earlier lead is already *Done*, a new lead is created.

## Prerequisites
Docker + Docker Compose v2.24+ (for `!reset`/`!override`) for the container workflow. For working without Docker: Node 22+, and `ffmpeg` only if you regenerate frames.

## Telegram setup

### 1. Create the bot (@BotFather)
1. Open [@BotFather](https://t.me/BotFather) → `/newbot` → choose a name and a username ending in `bot`.
2. Copy the token (`123456789:AAE…`) into `TELEGRAM_BOT_TOKEN` in `.env`. **Treat it like a password.** If it leaks, `/revoke` it in BotFather.

### 2. Get the chat ID(s) → `TELEGRAM_ADMIN_CHAT_IDS`
- **Private chat:** open your bot and press **Start** (a bot cannot message you first).
- **Group:** add the bot to the group and send any message there.

Then (while no webhook is set and the app is not running in polling mode):
```bash
curl -s "https://api.telegram.org/bot<TOKEN>/getUpdates" | python3 -m json.tool
```
Find `"chat": {"id": ...}`. Private chats have a positive ID (equal to your user ID), groups a negative one (`-100…` for supergroups).
Several chats: `TELEGRAM_ADMIN_CHAT_IDS=111111111,-1001234567890`. Every new lead is sent to each of them.

### 3. Get admin user IDs → `TELEGRAM_ADMIN_USER_IDS`
Only these Telegram user IDs may press **Take** / **Done**. Use the `"from": {"id": ...}` value from the same `getUpdates` output
(or ask [@userinfobot](https://t.me/userinfobot)). In a group, anyone can *see* the buttons, but presses from other users are rejected with a toast.

### 4. Webhook secret → `TELEGRAM_WEBHOOK_SECRET`
Any random 16–256 chars of `A-Za-z0-9_-`: `openssl rand -hex 32`. Telegram sends it back in `X-Telegram-Bot-Api-Secret-Token`; the API rejects requests without it.

### 5. Set the webhook (production)
Needs a public **HTTPS** URL (`PUBLIC_BASE_URL`) with the stack running:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec api node dist/scripts/set-webhook.js
# verify:
curl -s "https://api.telegram.org/bot<TOKEN>/getWebhookInfo" | python3 -m json.tool   # url set, last_error_message empty
```
The script registers `${PUBLIC_BASE_URL}/api/telegram/webhook`, `allowed_updates=["callback_query"]`, and the secret token.
Locally (`TELEGRAM_MODE=polling`) no webhook is needed: the API long-polls `getUpdates` (and removes any existing webhook when it starts).

## Cloudflare Turnstile
Create a widget in the Cloudflare dashboard (Turnstile → Add site). The **site key** is public (`VITE_TURNSTILE_SITE_KEY`, baked into the JS);
the **secret key** stays on the server (`TURNSTILE_SECRET_KEY`). The server verifies every token and (optionally) checks the hostname (`TURNSTILE_EXPECTED_HOSTNAME`).

For development, Cloudflare publishes test keys: site key `1x00000000000000000000AA` with secret `1x0000000000000000000000000000000AA` (always passes).

## Environment variables
Copy `.env.example` to `.env` (never commit it). The API validates everything at startup and exits listing the invalid *keys* (never the values).

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | development | `production` additionally requires `https://` for `SITE_ORIGIN` / `PUBLIC_BASE_URL` |
| `SITE_ORIGIN` | — | exact site origin, the only CORS-allowed origin |
| `PUBLIC_BASE_URL` | — | public URL for the Telegram webhook (required in `webhook` mode) |
| `TRUST_PROXY` | 1 | number of reverse proxies in front of the API (nginx = 1) — drives the client IP used for rate limits |
| `DATABASE_PATH` | /app/data/leads.db | SQLite file (named volume in Docker) |
| `TELEGRAM_BOT_TOKEN` | — | from BotFather |
| `TELEGRAM_ADMIN_CHAT_IDS` | — | comma-separated chats receiving leads |
| `TELEGRAM_ADMIN_USER_IDS` | — | comma-separated users allowed to press buttons |
| `TELEGRAM_WEBHOOK_SECRET` | — | webhook `secret_token` |
| `TELEGRAM_MODE` | webhook | `webhook` (prod) or `polling` (local dev) |
| `TELEGRAM_MAX_RETRIES` | 8 | attempts per notification before it is marked failed (backoff 2 s · 2ⁿ, max 10 min) |
| `TURNSTILE_SECRET_KEY` | — | Turnstile secret |
| `TURNSTILE_EXPECTED_HOSTNAME` | — | optional hostname check |
| `FORM_TOKEN_SECRET` | — | ≥32 chars, signs the form token (`openssl rand -hex 32`) |
| `FORM_MIN_FILL_SECONDS` | 3 | submissions faster than this are rejected |
| `RATE_LIMIT_PER_IP_MAX` / `_WINDOW_MINUTES` | 3 / 10 | per-IP limit on `POST /api/leads` |
| `RATE_LIMIT_GLOBAL_MAX` / `_WINDOW_MINUTES` | 100 / 60 | global cap across all clients |
| `DEDUP_WINDOW_MINUTES` | 30 | same phone/username inside the window is merged |
| `LEAD_RETENTION_DAYS` | 90 | leads older than this are deleted (checked hourly) |
| `DEFAULT_PHONE_REGION` | US | region for numbers typed without `+country` |
| `VITE_TURNSTILE_SITE_KEY` | — | public site key, used at **build time** by the frontend |
| `DOMAIN` | — | public domain for Caddy (prod compose only) |

## Run locally
```bash
cp .env.example .env
# edit .env: bot token, chat/user IDs, secrets. For a quick start use the Turnstile test keys above.
docker compose up --build
```
`docker-compose.override.yml` is applied automatically and gives you hot reload:

| URL | What |
|---|---|
| http://localhost:5173 | Vite dev server (proxies `/api` to the API — same origin) |
| http://localhost:3000/api/health | API |

In this mode `NODE_ENV=development` and `TELEGRAM_MODE=polling`, so button presses work without a public URL.
The SQLite file lives in the `api-data` volume; migrations run on API startup.

Without Docker: `cd backend && npm ci && npm run dev` (needs the variables in your environment, e.g. `node --env-file=../.env`),
and `cd frontend && npm ci && npm run dev` (Vite proxies `/api` to `localhost:3000`).

To try the production-like stack locally (nginx on :8080, no hot reload):
`docker compose -f docker-compose.yml up --build`

## Deploy on a single VPS with HTTPS
Caddy obtains and renews Let's Encrypt certificates automatically.

1. Point a DNS **A/AAAA record** for your domain at the VPS. Open only ports **22, 80, 443** in the firewall (`ufw allow 22,80,443/tcp && ufw allow 443/udp`).
2. Install Docker, then `git clone` the repository to e.g. `/opt/neon-arena`.
3. `cp .env.example .env` and set at least:
   `NODE_ENV=production`, `DOMAIN=club.example.com`, `SITE_ORIGIN=https://club.example.com`, `PUBLIC_BASE_URL=https://club.example.com`,
   `TELEGRAM_MODE=webhook`, `TRUST_PROXY=1`, the real Telegram values, real Turnstile keys (+ `VITE_TURNSTILE_SITE_KEY`), freshly generated `FORM_TOKEN_SECRET` and `TELEGRAM_WEBHOOK_SECRET`.
   `chmod 600 .env`.
4. Start (naming both files means the dev override is **not** loaded):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.yml -f docker-compose.prod.yml ps        # api should be "healthy"
   ```
5. Register the webhook (see [step 5](#5-set-the-webhook-production)).
6. Submit a test request on the site: it should appear in Telegram within a couple of seconds; press **Take** and check the message updates.
7. Schedule backups (below).

Updating: `git pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build` (migrations apply on start).

*Alternative: nginx + certbot on the host.* The `web` container binds to `127.0.0.1:8080` in the base compose file; proxy your host nginx to it
(`proxy_pass http://127.0.0.1:8080; proxy_set_header X-Forwarded-For $remote_addr;`), use `certbot --nginx`, and keep `TRUST_PROXY=1`.
Note that the container's nginx only trusts `X-Forwarded-For` from private networks, so never publish its port on a public interface.

## Backups (SQLite)
`scripts/backup-db.sh` runs a throwaway Alpine container with the data volume and uses `sqlite3 ".backup"`, which produces a consistent copy
even while the API is writing (WAL-safe — don't just `cp` the `.db` file). It checks `PRAGMA integrity_check`, gzips the result into `./backups`
and keeps the newest 14 (`KEEP=30` to change; `VOLUME=` if your compose project name differs from `neon-arena`).

```bash
scripts/backup-db.sh
# cron, daily 03:15 (crontab -e):
15 3 * * *  cd /opt/neon-arena && scripts/backup-db.sh >> backups/backup.log 2>&1
```
Copy `./backups` off the server too (rsync/rclone/object storage); a backup on the same disk is not a backup.

Restore:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop api
gunzip -c backups/leads-<timestamp>.db.gz > /tmp/leads.db
docker run --rm -v neon-arena_api-data:/data -v /tmp:/in alpine sh -c 'rm -f /data/leads.db-wal /data/leads.db-shm && cp /in/leads.db /data/leads.db && chown 1000:1000 /data/leads.db'
docker compose -f docker-compose.yml -f docker-compose.prod.yml start api
```
Note that backups contain personal data (names, phones): protect and rotate them like the database. They're covered by your retention policy too — old files are deleted after `KEEP` runs.

## Tests
```bash
cd backend
npm run typecheck
npm test        # vitest: use cases with fakes, domain, Telegram formatting/limiter, HTTP via fastify.inject, SQLite with real migrations
```
What is covered: `CreateLead` (honeypot, fill time, captcha, dedup/merge), `UpdateLeadStatus` (allow-list, transitions),
`ProcessNotificationJob` (429 `retry_after`, backoff, max retries, "not modified"), `PurgeOldLeads`, HTML escaping/injection in Telegram messages,
config validation, rate limiter, `400/413/429/401` HTTP behaviour, no stack traces in 500s, transactions rolling back.

## Regenerating the hero frames
Frames are committed (`frontend/public/frames`, ~5 MB) so Docker builds don't need ffmpeg. To rebuild them from `assets/keycaps.mp4`:
```bash
cd frontend && npm run frames        # needs ffmpeg; INPUT=… FRAMES=90 to override
```
The frame count is in `frontend/src/config.js` (`frameCount`). nginx caches `/frames/` for 30 days: if you change the frames, rename the folder (and `framesPath` in config) so visitors get the new ones.

## Before going to production
- [ ] Real Turnstile keys; `TURNSTILE_EXPECTED_HOSTNAME` set; `VITE_TURNSTILE_SITE_KEY` set **before** building the web image.
- [ ] `TELEGRAM_BOT_TOKEN`, `FORM_TOKEN_SECRET`, `TELEGRAM_WEBHOOK_SECRET` are freshly generated and only in the server's `.env` (`chmod 600`, not in git, not in images).
- [ ] `NODE_ENV=production`, `SITE_ORIGIN` / `PUBLIC_BASE_URL` are the real `https://` URLs; `TRUST_PROXY` matches your proxy chain (check that two different clients get different rate-limit buckets).
- [ ] `getWebhookInfo` shows your URL with no `last_error_message`; a test lead reaches Telegram; **Take/Done** work for admins and are refused for others.
- [ ] `TELEGRAM_ADMIN_USER_IDS` contains only people who should handle leads.
- [ ] HTTPS works, HTTP redirects, HSTS header present (Caddy); only ports 22/80/443 are open; the `api` container isn't published.
- [ ] Privacy: replace the placeholder consent text, add a privacy-policy page/link, and make sure the notice covers storing data and sending it through Telegram. Decide `LEAD_RETENTION_DAYS`.
- [ ] Backups scheduled, copied off-server, and a **restore rehearsed**.
- [ ] Logs: `LOG_LEVEL=info`, check `docker compose logs api` contains no names/phones (it logs masked phones only); Docker log rotation is set (10 MB × 3).
- [ ] Resource limits (`deploy.resources.limits`) fit your VPS; healthchecks are green.
- [ ] `npm audit` for both packages; plan a base-image update routine (`docker compose build --pull`).
- [ ] Replace placeholder content: club name, address, prices, room specs, phone, map, favicon/OG tags.
- [ ] Single API instance only: rate-limit counters and the Telegram send limiter are in-memory (fine for one VPS; use Redis if you scale out).
- [ ] Monitoring: external uptime check on `/api/health`; look at `notification_jobs` rows with `status='failed'` now and then.

## Security summary
Secrets only in server `.env` · zod strict schemas with max lengths + control/bidi-character stripping · Turnstile verified server-side + honeypot + signed form token with minimum fill time ·
per-IP (3 / 10 min) and global rate limits returning `429` + `Retry-After` · Telegram HTML escaping · webhook `secret_token` (timing-safe) + admin user allow-list ·
strict CORS, 8 KB body limit, helmet, CSP and security headers in nginx · parameterized queries via Drizzle · no personal data in logs (phones masked, bodies redacted) ·
central error handler `{ "error": { "code", "message" } }` with no stack traces · non-root, read-only containers with dropped capabilities.
