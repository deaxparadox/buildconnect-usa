# BuildConnect USA

A verified professional network for construction trades — think LinkedIn + Houzz + Yelp, built for contractors. Contractors get a public profile (photos, trades, credentials, reviews, project portfolio), find and message each other, and get verified through an AI-assisted document check with admin sign-off.

## Stack

- **Frontend/SSR:** TanStack Start (React 19) + Vite
- **Backend:** Supabase — Postgres, Auth, Storage, Realtime, and Edge Functions (Deno). The browser talks to Postgres directly; **RLS policies + column grants are the security model**, not an API server.
- **Payments:** Stripe (Checkout + Customer Portal + webhook-driven subscription sync)
- **Package manager:** [bun](https://bun.sh) — this project does not use `npm`/`npx`

## Prerequisites

- [bun](https://bun.sh) 1.x
- A Supabase project (hosted, or run locally via the [Supabase CLI](https://supabase.com/docs/guides/cli) if you want offline dev)
- Docker + Docker Compose, if you want to run the app in a container instead of directly on your machine

## Environment variables

Copy `.env.example` to `.env` and fill in real values:

```bash
cp .env.example .env
```

| Variable | Used by | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Client bundle | Inlined at **build** time |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client bundle | Inlined at **build** time |
| `SUPABASE_URL` | SSR (server-side render) | Read at **runtime** via `process.env` |
| `SUPABASE_PUBLISHABLE_KEY` | SSR | Read at **runtime** |
| `GOOGLE_API_KEY` | Edge Function only (AI verification check) | Never reaches the client; not needed for local frontend dev |

Server-only secrets (Stripe secret key, Resend, the Supabase service-role key) are never set here — they live only in Supabase Edge Function config, configured via the Supabase CLI (`supabase secrets set`).

## Running locally (without Docker)

```bash
bun install
bun run dev
```

Opens at `http://localhost:8080` (this project's configured dev port — not Vite's usual 5173).

Other scripts: `bun run build`, `bun run lint`, `bun run format`.

## Running with Docker

Two separate setups — dev (hot reload) and prod (built image) — each with its own `Dockerfile.*` and `docker-compose.*.yml`. A `Makefile` wraps the common commands:

```bash
make help       # list everything below

make dev-up     # build + start the dev container, hot reload, http://localhost:5173
make dev-logs   # follow its logs
make dev-down   # stop it

make prod-build # build the prod image only, no run
make prod-up    # build + start the prod container, http://localhost:3000
make prod-logs  # follow its logs
make prod-down  # stop it
```

### Dev vs. prod, and why they're different images

- **`Dockerfile.dev`** installs dependencies once into the image, then `docker-compose.dev.yml` bind-mounts your working directory over `/app` so edits on your machine trigger Vite's hot reload inside the container. An anonymous volume over `/app/node_modules` stops the bind mount from shadowing the image's own (Linux-built) install with whatever's on your host.
- **`Dockerfile.prod`** is a multi-stage build: a `builder` stage installs dependencies and runs a real production build, then a slim `runner` stage copies out only the built output (`.output/`) — no source, no dev dependencies, no `node_modules` at runtime.

**Why the prod build needs `NITRO_PRESET=node-server`:** this app's default build target (set by the Lovable-provided `vite.config.ts`, which this project's convention says not to hand-edit) targets Cloudflare Workers, not a plain Node/Bun server — that output can't be `bun run`'d directly in a container. `Dockerfile.prod` overrides just the build preset to Nitro's `node-server` target, which produces a normal, runnable `.output/server/index.mjs` entry point that listens on `$PORT` like any typical server. This is the same fix already identified in `TODO.md` for the pre-existing "`bun run preview` is broken" issue — Docker is what actually acts on that decision.

### Build-time vs. runtime env vars in Docker

`VITE_`-prefixed variables get compiled into the client bundle **during the build**, so `docker-compose.prod.yml` passes them as Docker build `args` (substituted from your root `.env` file), not just runtime environment. The non-`VITE_` SSR variables are still supplied as normal container runtime environment (`env_file: .env`), since those are read fresh via `process.env` on each request — no rebuild needed if they change.

## Project structure

```
src/
  routes/            # file-based routing (TanStack Start) — see src/routes/README.md
  components/        # shared UI + feature components
  hooks/              # shared React hooks
  integrations/       # Supabase client setup
supabase/
  migrations/         # every schema change, RLS policy, and RPC — the real source of truth for the data model
  functions/          # Edge Functions (Deno) — verification AI check, Stripe webhook/checkout/portal
docs/
  HANDOFF.md          # session-continuity context — read this first if you're new
  V1-DECISIONS-AND-SCOPE.md  # the live scope/plan doc
  FLOWS.md            # every user-facing flow, implemented or not, with what to click through to verify it
  specs/, superpowers/plans/  # design specs and implementation plans for every feature, in the order they were built
```

## Database changes

All schema/RLS/RPC changes are Supabase migrations under `supabase/migrations/`, applied with the Supabase CLI:

```bash
supabase db push
```

There is no local ORM or schema file to edit directly — the migrations are the source of truth. Every new table ships with RLS from the start, reasoned about as if a hostile client were calling the API directly (bypassing the app's own UI).

## Contributing / working conventions

See `CLAUDE.md` for the full set of engineering rules this project follows (security posture, spec-before-implementation workflow, branch/merge conventions, etc.) if you're picking up work here.
