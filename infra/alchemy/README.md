# pyclashbot.app infrastructure

One Cloudflare Worker deployed with Alchemy v2. It shares the account-level
`alchemy-state-store` with RoyalEstrat, so there is no store config here.

## Commands

```bash
pnpm install                # repo root
bun install                 # infra/alchemy

pnpm infra:dev
pnpm infra:plan
pnpm infra:deploy
pnpm infra:typecheck
```

Or from this directory: `bun install`, `bunx alchemy dev`,
`bunx alchemy deploy --stage prod`.

## Why StaticSite

TanStack Start 1.131 builds through Nitro and hides the SSR bundle from
`Cloudflare.Website.Vite`. `StaticSite` runs `vite build` and uploads
`.output/server/index.mjs` plus `.output/public`.

## Runtime notes

- `wrangler.jsonc` exists only so Nitro sees `nodejs_compat` at build time.
  Without it, Nitro bundles unenv's `AsyncLocalStorage` and 404/error paths
  return 500.
- `prerender.autoSubfolderIndex` is off so `/license` is served directly
  rather than redirected to `/license/`.
- `public/_headers` marks hashed `/assets/*` immutable.

## Configuration

| Name | Required | Purpose |
| --- | --- | --- |
| `GITHUB_TOKEN` | yes | GitHub API for release pages, README, LICENSE; also used during prerender |
| `API_ROUTE_SECRET` | prod | Gate code for `/api/webhook/*` |
| `DISCORD_WEBHOOK_RELEASE` | prod | Release announcement webhook |
| `DISCORD_WEBHOOK_PRERELEASE` | prod | Pre-release announcement webhook |
| `ANALYTICS_ID` | no | Server-side umami ID |
| `VITE_ANALYTICS_ID` | no | Public umami ID (defaults to `ANALYTICS_ID`) |
| `WEBSITE_DOMAIN` | no | Custom hostname, e.g. `pyclashbot.app` |
| `WEBSITE_ALIASES` | no | Comma-separated aliases, e.g. `www.pyclashbot.app` |

The deploy workflow only passes `WEBSITE_DOMAIN` for the `prod` stage, so a
preview can never steal the apex.

## CI token

`CLOUDFLARE_API_TOKEN` needs:

- Account: **Workers Admin**
- Account: **Secrets Store Read** + **Secrets Store Write** (binding the
  state-store token requires Write)
- Zone: **DNS Write**, **Workers Routes Write**, **Zone Read**

CI secrets: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`,
`SITE_GITHUB_TOKEN`, `API_ROUTE_SECRET`, the two Discord URLs. Variables:
`WEBSITE_DOMAIN`, `WEBSITE_ALIASES`, `ANALYTICS_ID`, `VITE_ANALYTICS_ID`.

## Rotating the webhook code

1. Put the new value in this directory's `.env` and the site repo's
   `API_ROUTE_SECRET`.
2. Deploy `prod`.
3. Set `DISCORD_WEBHOOK_CODE` in `pyclashbot/py-clash-bot` to the same value.

## Cutover

The zone is in the same Cloudflare account, public DNS now resolves to
Cloudflare, and the Worker owns `pyclashbot.app` + `www.pyclashbot.app`. The
Vercel analytics CNAME and CAA records are in place.

Before merging, remove the AWS stack from a checkout that still has
`sst.config.ts` (the current `master`), using the `pyclashbot` AWS profile:

```bash
bunx sst remove --stage production
```

Then delete the Route53 hosted zone `Z018325532CS6EQFY59HX` and remove the
`amazon.com` CAA record. This branch deletes the SST config, types, and
dependency, so keep the pre-merge checkout until that cleanup is done.
