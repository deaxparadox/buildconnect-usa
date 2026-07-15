# Production Deployment Guide

For deploying (or re-deploying) BuildConnect USA on the actual server. This is separate from `README.md`, which covers local development.

**Current known deployment:** the app is already reachable at `http://116.202.210.102:20270/`, currently running in **dev mode** (not a production build) — this guide's job is to switch that same server over to the real production setup (`Dockerfile.prod`/`docker-compose.prod.yml`) on the same port, so it's a proper production deployment instead of a dev server exposed to the internet.

**Decisions already made** (don't re-litigate these without checking with the team first):
- **Supabase project:** stays the same one used throughout development — no migration to a fresh project yet. That happens later, closer to real launch.
- **Stripe:** stays in **test mode** — no real payments should process. Do not swap in live Stripe keys as part of this deploy.
- **Domain:** none yet — this deploys to the server's IP + port (`116.202.210.102:20270`), not a domain name.

---

## 1. Get onto the server

This is a shared server hosting multiple projects (separate Linux users per project). Whoever has SSH access to the account this project runs under should follow the rest of this guide from that account, in this project's directory.

```bash
ssh <the-right-user>@116.202.210.102 -p 2299
cd <path-to-this-project>
```

If you're not sure which account/path this project lives under, check with whoever originally set up the server — I (the agent working on this repo) don't have that access from my side and can't confirm it directly.

## 2. Check what's currently running on port 20270

Before starting the new production container, find and stop whatever's currently serving the dev instance on this port, so the two don't collide. Common possibilities — check for whichever applies:

```bash
# If it's a systemd service:
sudo systemctl status <service-name>
sudo systemctl stop <service-name>

# If it's running in tmux/screen:
tmux ls        # or: screen -ls
# attach to it, stop the process with Ctrl+C, then detach/exit

# If it's managed by pm2:
pm2 list
pm2 stop <name-or-id>

# If it's just a bare background process:
lsof -i :20270          # find the PID listening on the port
kill <PID>              # stop it
```

Confirm the port is free before continuing:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:20270/
# should fail to connect (not return 200) once the old process is stopped
```

## 3. Pull the latest code

```bash
git checkout master
git pull
```

This should bring in everything through the Portfolio feature and the Docker/Makefile setup — confirm with:

```bash
git log --oneline -5
# should show recent commits including Portfolio and Docker-related work
```

## 4. Set up the server's `.env` file

If a `.env` file doesn't already exist here, create one from the template and fill in real values:

```bash
cp .env.example .env
```

Fill in (see `.env.example`'s comments for which vars are build-time vs. runtime):

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` — the **same existing Supabase project** already used throughout development (do not point this at a different project).
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PROJECT_ID` — same values as above, non-`VITE_`-prefixed (used server-side).
- `GOOGLE_API_KEY` — only needed if the AI verification check Edge Function needs it locally; usually not required for the frontend container itself.

**Do not put Stripe secret keys, the Supabase service-role key, or Resend keys in this file** — those live only in Supabase Edge Function config (`supabase secrets set`), never in the app server's own `.env`.

## 5. Set the port for this server

This server exposes the app on port `20270`, not the default `3000` the compose file uses locally. Add this line to the same `.env` file:

```bash
echo "PROD_PORT=20270" >> .env
```

(`docker-compose.prod.yml` reads `PROD_PORT` to decide which host port to publish the container on — defaults to `3000` if unset, which is why local dev doesn't need this line.)

## 6. Build and start the production container

```bash
make prod-up
```

This runs `docker compose -f docker-compose.prod.yml up -d --build`, which:
1. Builds the app with `NITRO_PRESET=node-server` (a real runnable server, not the default Cloudflare-targeted build).
2. Starts it listening on port `3000` inside the container, published to `20270` on the host (per step 5).

Check it started cleanly:

```bash
make prod-logs
```

You should see a line like `Listening on: http://localhost:3000/ (all interfaces)` with no errors above it. Press `Ctrl+C` to stop following logs (the container keeps running).

## 7. Verify it's actually live

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:20270/
# should print 200
```

Then from your own browser (not the server), visit `http://116.202.210.102:20270/` and confirm the site loads.

## 8. Test as each role

Once it's up, do a full pass as each access level before considering this done — see `docs/FLOWS.md`'s "How to use this for testing" section for the full breakdown (signed-out, free tier, Pro/Elite, verified, admin). At minimum:

- Sign up a fresh account, confirm it lands on the Dashboard.
- Save a company profile, confirm it persists after a reload.
- Browse the directory as a free-tier account (should see the upgrade prompt) and as Pro/Elite (should see real results).
- Send a Stripe test-mode payment (`4242 4242 4242 4242`) to upgrade a test account, confirm the tier updates.
- Message between two test accounts, confirm real-time delivery.
- Submit a review between two accounts that have exchanged messages.
- Add a portfolio project with photos, confirm it shows on the public profile.

`docs/FOR-MELVIN-testing-guide.md` is the same checklist written in plain language, if you want to hand it to a non-technical tester instead.

## If something goes wrong

- **Container won't start / crashes immediately:** check `make prod-logs` for the actual error — most likely a missing or wrong `.env` value.
- **Port conflict:** confirm step 2 actually stopped the old dev process (`lsof -i :20270` should show nothing, or only the new container, before running `make prod-up`).
- **Need to roll back to the dev server temporarily:** `make prod-down`, then restart whatever was running before (see step 2).

## Redeploying later (after this first time)

Once this is set up, a normal redeploy after new code lands on `master` is just:

```bash
git pull
make prod-down
make prod-up
```
