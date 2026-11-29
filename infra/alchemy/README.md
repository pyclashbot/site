# pyclashbot.app infrastructure (Alchemy v2 / Bun)

This directory owns the Cloudflare deployment of the site. It mirrors the
RoyalEstrat Alchemy setup with one difference: it is intentionally small.
There is a single Worker; no Durable Objects, buckets, or queues.

Alchemy runs from this directory in Bun, while the site itself stays on
pnpm. The directory is outside the pnpm workspace and has its own lockfile.

## Commands

```bash
cd infra/alchemy
bun install

bun run typecheck

# workers.dev preview / production URL (no custom domain)
bunx alchemy dev
bunx alchemy deploy --stage develop

# production, attaches pyclashbot.app + www.pyclashbot.app
WEBSITE_DOMAIN=pyclashbot.app WEBSITE_ALIASES=www.pyclashbot.app \
  bunx alchemy deploy --stage prod
```

From the repo root: `pnpm infra:plan`, `pnpm infra:deploy`,
`pnpm infra:destroy`, `pnpm infra:typecheck`.

## Why StaticSite, not Website.Vite

Alchemy's `Cloudflare.Website.Vite` deploys the server bundle from the
`ssr` Vite environment. This app is on TanStack Start 1.131, whose Vite
integration builds through Nitro: `ssr` is emitted with
`build.write: false`, TanStack captures it internally, and Nitro produces
`.output/server/index.mjs`. `Website.Vite` therefore sees no server bundle
and would deploy static assets only, breaking SSR and `/api/webhook/*`.

`vite.config.ts` sets Nitro's `target: "cloudflare-module"`, and the stack
uses `Cloudflare.Website.StaticSite` to run the same `vite build`, then
upload:

- `.output/server/index.mjs` as the Worker entry
- `.output/public` as the Worker's static assets

This keeps the app on its current TanStack Start version. Moving to
`Website.Vite` is possible after upgrading to a TanStack Start release with
the Vite-native `@tanstack/react-start/server-entry` (1.170+); that upgrade
is a separate, larger change.

## Runtime notes

- `wrangler.jsonc` exists only so Nitro sees `nodejs_compat` at build time.
  Without it, Nitro bundles unenv's `AsyncLocalStorage`, whose `run()` does
  not survive an `await`; TanStack's error/not-found paths then return 500.
  Alchemy still owns the actual Worker configuration; this file is not used
  to deploy.
- `prerender.autoSubfolderIndex` is disabled so the prerendered output is
  `license.html` / `contributing.html`. Cloudflare then serves `/license`
  directly instead of redirecting to `/license/`.
- `public/_headers` marks hashed `/assets/*` as immutable.

## Why there is no state store config

`Cloudflare.state()` resolves to the account-level `alchemy-state-store`,
which RoyalEstrat already bootstrapped. Both stacks share the same
Cloudflare account (and the same local OAuth profile), so the site reuses
that store rather than provisioning another one.

## Configuration

Alchemy resolves these at deploy time from `.env` or the shell/CI env.
Locally, the OAuth profile is usually enough for Cloudflare; CI should use
`CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`.

| Name | Required | Purpose |
| --- | --- | --- |
| `GITHUB_TOKEN` | yes | GitHub API for release pages, README, LICENSE; also passed to the build for prerendering |
| `API_ROUTE_SECRET` | prod | `code` query secret for `/api/webhook/*`; missing means the routes fail closed |
| `DISCORD_WEBHOOK_RELEASE` | prod | Release announcement webhook |
| `DISCORD_WEBHOOK_PRERELEASE` | prod | Pre-release announcement webhook |
| `ANALYTICS_ID` | no | Server-side umami website ID |
| `VITE_ANALYTICS_ID` | no | Public umami website ID (defaults to `ANALYTICS_ID`) |
| `WEBSITE_DOMAIN` | no | Custom hostname, e.g. `pyclashbot.app` |
| `WEBSITE_ALIASES` | no | Comma-separated aliases, e.g. `www.pyclashbot.app` |

`WEBSITE_DOMAIN` is optional so previews can deploy on `workers.dev`
without touching production DNS. The GitHub workflow only passes it for the
`prod` stage.

## Deployment automation

`.github/workflows/deploy.yml` deploys `develop` on pushes to `develop` and
`prod` on pushes to `master`. It expects:

Secrets: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`,
`SITE_GITHUB_TOKEN`, `API_ROUTE_SECRET`, `DISCORD_WEBHOOK_RELEASE`,
`DISCORD_WEBHOOK_PRERELEASE`.

Variables: `WEBSITE_DOMAIN`, `WEBSITE_ALIASES`, `ANALYTICS_ID`,
`VITE_ANALYTICS_ID`.

Until those are set, deploy locally with `.env` and the OAuth profile.

### CI token permissions

The `CLOUDFLARE_API_TOKEN` used by CI needs:

- Account: **Workers Editor** (update/deploy existing Workers) or
  **Workers Admin** (also create/delete Workers and new stages)
- Account: **Secrets Store Read** and **Secrets Store Write** — both are
  required for Alchemy to load the `alchemy-state-store` credentials.
  Reading the state-store token uses an edge-preview Worker that binds a
  Secrets Store secret, and binding requires Write/Edit even though nothing
  is modified. Read alone fails with `Secrets store binding authorization
  failed`.
- Zone: **DNS Write**, **Workers Routes Write**, **Zone Read**, scoped to
  `pyclashbot.app`.

A token with only Workers Editor will fail at “Refreshing Cloudflare State
Store credentials” with `Unauthorized`, because listing the account's
Secrets Store is a separate permission. Adding Read but not Write moves the
failure to the secret-binding step.

## Rotating the webhook gate code

`API_ROUTE_SECRET` is the `code` query parameter that
`pyclashbot/py-clash-bot`'s release workflow sends as
`DISCORD_WEBHOOK_CODE`. Rotate in this order:

1. Put the new value in `infra/alchemy/.env` and in the site repo's
   `API_ROUTE_SECRET` secret.
2. Deploy the `prod` stage.
3. Set `DISCORD_WEBHOOK_CODE` in `pyclashbot/py-clash-bot` to the same
   value.

Doing step 3 before step 2 leaves release notifications pointing at a
Worker that still rejects the new code.

## DNS cutover status

The `pyclashbot.app` zone is now in the same Cloudflare account as
RoyalEstrat. The Route53 records were imported, and:

- `analytics.pyclashbot.app` CNAME to Vercel was restored (DNS-only).
- CAA now allows `letsencrypt.org` and `pki.goog` in addition to
  `amazon.com`. The old Amazon-only CAA would have blocked Universal SSL.
  Remove `amazon.com` after the AWS stack is gone.
- The apex and `www` A records that pointed at CloudFront were removed.
  Alchemy's Worker custom-domain attach created the proxied `AAAA 100::`
  placeholder records; do not recreate A records for those hostnames.
- `prod` is attached to `pyclashbot.app` and `www.pyclashbot.app` with a
  valid Let's Encrypt certificate.

What remains is registrar propagation: change the nameservers at
Squarespace Domains to `benedict.ns.cloudflare.com` and
`serena.ns.cloudflare.com`. Until public resolvers see them, `dig @1.1.1.1`
still returns the Route53/AWS records and traffic keeps hitting CloudFront.
Once public DNS switches, verify both hostnames, then remove the AWS stack
and disable SST autodeploy.
