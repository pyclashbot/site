# Website for py-clash-bot

A site for [the py-clash-bot project](https://github.com/pyclashbot/py-clash-bot),
deployed to Cloudflare with Alchemy v2.

## Development

```bash
bun install
bun run dev          # Alchemy + Vite, http://localhost:3000
bun run build        # Nitro output in .output/
bun run typecheck
bun run check
```

## Infrastructure

`alchemy.run.ts` is the whole stack: one `Cloudflare.Website.StaticSite`
Worker. It shares RoyalEstrat's account-level `alchemy-state-store`.

```bash
bun run plan
bunx alchemy deploy --stage prod
bunx alchemy destroy --stage develop
```

`StaticSite` is used instead of `Website.Vite` because TanStack Start 1.131
builds through Nitro and hides the SSR bundle from Vite. It uploads
`.output/server/index.mjs` plus `.output/public`.

`wrangler.jsonc` exists only so Nitro sees `nodejs_compat` at build time.
Without it, Nitro bundles unenv's `AsyncLocalStorage` and 404/error paths
return 500.

### Configuration

Store local values in `.env` (gitignored).

| Name | Required | Purpose |
| --- | --- | --- |
| `GITHUB_TOKEN` | yes | GitHub API for release pages, README, LICENSE |
| `API_ROUTE_SECRET` | prod | Gate code for `/api/webhook/*` |
| `DISCORD_WEBHOOK_RELEASE` | prod | Release announcement webhook |
| `DISCORD_WEBHOOK_PRERELEASE` | prod | Pre-release announcement webhook |
| `ANALYTICS_ID` | no | Server-side umami ID |
| `VITE_ANALYTICS_ID` | no | Public umami ID |
| `WEBSITE_DOMAIN` | no | Custom hostname, e.g. `pyclashbot.app` |
| `WEBSITE_ALIASES` | no | Comma-separated aliases, e.g. `www.pyclashbot.app` |

The deploy workflow only passes `WEBSITE_DOMAIN` for `prod`, so previews
cannot steal the apex.

### CI token

`CLOUDFLARE_API_TOKEN` needs:

- Account: **Workers Admin**
- Account: **Secrets Store Read** + **Secrets Store Write**
- Zone: **DNS Write**, **Workers Routes Write**, **Zone Read**

CI secrets: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`,
`SITE_GITHUB_TOKEN`, `API_ROUTE_SECRET`, the two Discord URLs. Variables:
`WEBSITE_DOMAIN`, `WEBSITE_ALIASES`, `ANALYTICS_ID`, `VITE_ANALYTICS_ID`.

### Rotating the webhook code

1. Put the new value in `.env` and the site repo's `API_ROUTE_SECRET`.
2. Deploy `prod`.
3. Set `DISCORD_WEBHOOK_CODE` in `pyclashbot/py-clash-bot` to the same value.

### DNS

The zone is in the same Cloudflare account. The Worker owns
`pyclashbot.app` + `www.pyclashbot.app`; the analytics and pymemuc
subdomains point at their respective providers.
