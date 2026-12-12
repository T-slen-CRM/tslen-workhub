# T-Slen Workhub

Open source, self-hosted CRM and team workspace platform for small and medium businesses — combining CRM, HR, project management, scheduling, and internal communication in one app.

## Demo

![T-Slen Workhub walkthrough](docs/demo/workhub-full-walkthrough.gif)

| | |
|---|---|
| **Dashboard & company feed** ![Dashboard](docs/demo/01-dashboard.gif) | **Task boards, comments & phases** ![Task board](docs/demo/02-kanban-task-comment-move.gif) |
| **Request a day off** ![Request time off](docs/demo/03-personal-schedule-request-vacation.gif) | **Approve requests & track on the company calendar** ![Approve on company calendar](docs/demo/04-approve-request-company-calendar.gif) |

## Features

- **Company management** — company profiles, company-wide rules, job positions
- **Task & project management** — task list, task manager, task phases/projects
- **HR tools** — days-off rules and approvals, user & group management
- **Scheduling** — personal and shared team calendars, Google Calendar sync
- **Video meetings** — built-in calls via LiveKit, plus Google Meet integration
- **Team chat** — real-time messaging over WebSockets
- **Main wall** — company-wide posts and announcements feed
- **Inventory management**
- **Slack notifications** for application errors/warnings/info
- **Pomodoro timer** for focus tracking
- **macOS desktop app** — an Electron shell (`packages/desktop`) that loads your own server in a native window; see that package's README

## Tech stack

- **Backend:** NestJS, TypeORM + PostgreSQL, JWT auth, WebSockets, Swagger
- **Frontend:** Angular 22
- **Desktop:** Electron (macOS shell, `packages/desktop`)
- **Integrations:** Google Calendar & Meet APIs, LiveKit, Slack API, Firebase (storage), Nodemailer
- **Deployment:** Docker multi-stage build

## External API

Tasks can also be listed and created from outside the app — scripts, CI,
Zapier, or any other external tool — using a personal API token, separate
from the web app's login session. See
[`docs/api/external-tasks-api.md`](docs/api/external-tasks-api.md) for the
full reference.

## Getting started

1. Copy `.env.example` to `.env`. `JWT_SECRET` needs a real value; Google,
   Slack, and Firebase credentials can stay as placeholders for a first
   run — those integrations are optional and only needed for Calendar
   sync, Slack alerts, and file uploads respectively. `DB_*` values only
   matter for bare-metal dev (steps 4–5, against your own Postgres) — the
   Docker Compose quickstart below needs no DB credentials at all.
2. Copy `packages/web/src/environments/environment.prod.ts.example` to
   `environment.prod.ts` in the same folder (gitignored, same idea as
   `.env.example` → `.env`). Leave `livekitUrl` empty to use the Compose
   quickstart's self-hosted LiveKit server, or set it to your own LiveKit
   server/Cloud project URL. Leave `protocol` as `http://` for the Compose
   quickstart (step 6) — only change it to `https://` if you're building
   for a real HTTPS deployment behind Traefik (step 7).
3. Install dependencies:
   ```bash
   npm install
   cd packages/web && npm install
   ```
4. Run the backend:
   ```bash
   npm run start:dev
   ```
5. Run the frontend:
   ```bash
   cd packages/web && npm start
   ```
6. Or run the whole stack with Docker Compose — Postgres, a self-hosted
   LiveKit server, and the app:
   ```bash
   docker compose up
   ```
   No external accounts and no DB credentials are required to boot. The
   schema is created automatically (TypeORM `synchronize`, since `.env`'s
   default `MODE=DEV`); for a `MODE=PROD` deployment, `synchronize` is
   disabled and `npm run migration:run` runs automatically on boot
   instead - `migrations/initial-schema` builds the full schema from
   scratch, so this works against a genuinely empty database with no
   manual bootstrap step.
7. For a production deployment behind Traefik with automatic HTTPS, on a
   fresh Debian or Ubuntu VPS:
   1. Clone this repo on the server, copy `provision-vps.sh.example` to
      `provision-vps.sh` (gitignored, same idea as `.env.example` → `.env`),
      then `chmod +x provision-vps.sh && sudo ./provision-vps.sh`. One-time
      OS setup: firewall (ufw), fail2ban, automatic security updates,
      Docker Engine + Compose plugin, and the `tslen-net` Docker network
      that Traefik, Postgres and the app all share. It does **not** start
      the app itself, and it does not touch SSH's root/password login
      unless you explicitly opt in (see the script's `HARDEN_SSH` comment)
      - confirm key-based SSH login works before ever disabling password
      auth.
   2. Point the domain's DNS A/AAAA record at the server's IP.
   3. Copy `docker-compose.postgres.yml.example`,
      `docker-compose.traefik.yml.example`, and
      `traefik-dynamic/tslen-workhub.yml.example` to their real
      (gitignored) names, and `.env.example` to `.env` - fill in real
      values (`DB_USER`/`DB_PASSWORD`/`DB_SCHEMA`, `ACME_EMAIL`, your
      domain, LiveKit keys, etc.); set `DB_HOST=tslen-postgres`. Set the
      domain in `traefik-dynamic/tslen-workhub.yml` too (Traefik routes to
      the app container by name over Docker's network DNS, not via
      labels - see the comments in `docker-compose.traefik.yml.example`
      for why). Place credential JSON files under `./credentials/`.
   4. From the repo root (so Compose picks up `.env` automatically):
      ```bash
      docker compose -f docker-compose.postgres.yml up -d
      docker compose -f docker-compose.traefik.yml up -d
      ```
   5. Copy `start.sh.example` to `start.sh`, then
      `chmod +x start.sh && ./start.sh`. On first boot, `migration:run`
      builds the entire schema from `migrations/initial-schema` - no
      manual bootstrap needed even on a brand-new, empty database.
   6. **Optional hardening:** to take the origin off the public internet and
      serve the app only through Cloudflare's edge (no bypassable origin
      ports), see [`docs/ops/cloudflare-tunnel.md`](docs/ops/cloudflare-tunnel.md).

## Continuous deployment

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
auto-redeploys the app to production on every merge to `main` (after
`main-ci` passes), in two stages:

1. **`build`** - builds the Docker image on the GitHub-hosted runner
   (plenty of RAM, unlike a small VPS - building on the server itself
   used to OOM-kill Traefik/Postgres mid-deploy) and pushes it to
   [GitHub Container Registry](https://github.com/T-slen-CRM/tslen-workhub/pkgs/container/tslen-workhub)
   as `ghcr.io/t-slen-crm/tslen-workhub:latest` (and `:<commit-sha>`).
   Nothing sensitive ends up in the image either way - the build only
   sees the handful of public values baked into the frontend bundle
   (repo variables, see below), never runtime secrets -
   it would ideally be public given that, matching this repo, but this
   org's package-visibility policy blocks that, so it's private. The
   server authenticates to pull it (see below).
2. **`deploy`** - SSHes into the server, whose forced command just
   `docker pull`s the new image and restarts the container - no build
   happens there anymore. Runtime secrets are fetched on the server
   itself, from Bitwarden Secrets Manager (or a local `.env` fallback) -
   see [docs/ops/secrets-bitwarden.md](docs/ops/secrets-bitwarden.md).

It's wired to one specific server via three repo secrets -
`DEPLOY_SSH_KEY`, `DEPLOY_HOST`, `DEPLOY_USER` - so
forking this repo to self-host doesn't turn this workflow on
automatically; it only runs once those secrets exist.

To wire it up for your own server: generate a dedicated keypair just for
this (don't reuse your own interactive SSH key - if the GitHub secret
ever leaks, you want to be able to revoke it without losing your own
login), and add its public half to `deploy`'s `~/.ssh/authorized_keys`
with a forced command restricting what it can do over SSH, e.g.:

```
command="cd ~/tslen-workhub && ./deploy-image.sh",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... github-actions-deploy
```

(copy `deploy-image.sh.example` to `deploy-image.sh` first, the same way
step 7.5 above does for `start.sh`.) Then set the four secrets under repo Settings → Secrets and
variables → Actions: `DEPLOY_SSH_KEY` = the private key, `DEPLOY_HOST`
= your server's IP, `DEPLOY_USER` = `deploy`. Under the **Variables** tab
of the same page, set the public frontend build config: `BACKEND_DOMAIN`
(required), `API_VERSION`, `APP_PORT`, `IS_DEMO`, `IP_CHECKER_URL`,
`FTP_DOMAIN`, `LIVEKIT_PUBLIC_URL` - same values as your `.env`, and all
of them end up readable in the shipped JS bundle anyway, so never put a
real secret there.

To keep the server's SSH port closed to the public internet, put the
server on a [NetBird](https://netbird.io) network and add a fourth
secret, `NETBIRD_SETUP_KEY`: a reusable, ephemeral setup key whose
auto-assigned group (e.g. `ci`) has an access policy allowing only TCP
22 to the server. The `deploy` job then joins NetBird for the duration
of the run, and `DEPLOY_HOST` must be the server's NetBird IP instead of
its public one. Without that secret it deploys over public SSH. If your GHCR package ends up
private (either by choice, or because your org blocks public packages
like this one does), authenticate the server to pull it once, as the
`deploy` user: `docker login ghcr.io -u <your-github-username> -p
<a personal access token with read:packages>` - persists in
`~/.docker/config.json`, so every future automated pull just works. If
you'd rather keep building on the server itself (no GHCR), point the forced command at `./start.sh`
instead - both scripts exist side by side for this reason.

## CI checks

Every push and pull request against `main` runs via GitHub Actions
([`.github/workflows/main-ci.yml`](.github/workflows/main-ci.yml)):

- **Backend** (repo root): lint (`npm run lint`), e2e tests
  (`npm run test:e2e`), unit tests (`npm run test:unit`)
- **Frontend** (`packages/web`): Angular lint (`npm run lint`, i.e.
  `ng lint`)

Run the same checks locally before pushing:

```bash
npm run lint && npm run test:unit && npm run test:e2e   # backend, from repo root
cd packages/web && npm run lint                          # frontend
```

The frontend lint gate uses ESLint's bulk-suppressions feature
(`packages/web/eslint-suppressions.json`) so it only fails on **new**
lint violations, not the pre-existing backlog. If you touch a file
enough to clear a rule's suppressed violations there, regenerate the
suppressions file from `packages/web/`:

```bash
./node_modules/.bin/eslint "src/**/*.ts" "src/**/*.html" --suppress-all
```

## License

MIT
