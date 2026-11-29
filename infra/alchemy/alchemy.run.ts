import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Stage } from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

/**
 * Canonical infrastructure for pyclashbot.app.
 *
 * This mirrors the RoyalEstrat Alchemy setup, but is deliberately smaller:
 * one Worker (Nitro's `cloudflare-module` output + static assets) on the
 * shared Cloudflare account. `Cloudflare.state()` resolves to the account's
 * default `alchemy-state-store`, so no second state store is provisioned.
 *
 * The app is on TanStack Start 1.131, whose Vite integration builds through
 * Nitro and captures its SSR output internally (`website/ssr` never calls
 * `writeBundle`). Alchemy's `Cloudflare.Website.Vite` therefore sees no
 * server bundle and would deploy assets only. `StaticSite` runs the same
 * `vite build`, then uploads Nitro's generated Worker and public directory.
 *
 * Run from this directory (or via the root `pnpm infra:*` scripts):
 *
 *   bunx alchemy dev
 *   bunx alchemy deploy --stage develop
 *   bunx alchemy deploy --stage prod
 *
 * Stage is the unit of preview and teardown. The Worker name and its
 * workers.dev URL are derived from the stage. Set `WEBSITE_DOMAIN` (and
 * optionally `WEBSITE_ALIASES`) once the pyclashbot.app zone is active in
 * Cloudflare to attach custom hostnames.
 */
export default Alchemy.Stack(
	"PyClashBotSite",
	{
		providers: Cloudflare.providers(),
		state: Cloudflare.state(),
	},
	Effect.gen(function* () {
		const stage = yield* Stage;
		const isProd = stage === "prod" || stage === "production";

		// GITHUB_TOKEN is required: the release pages, README and LICENSE all
		// come from GitHub. It is also exported to the build so prerendering
		// can authenticate those requests.
		const githubToken = yield* Config.Redacted("GITHUB_TOKEN");
		if (Redacted.value(githubToken).trim().length === 0) {
			return yield* Effect.die(
				new Error("GITHUB_TOKEN is empty; refusing to clear the Worker secret"),
			);
		}

		// Webhook secrets are optional at deploy time so preview stages do not
		// need them. The routes fail closed (500 on missing config, 401 on a
		// bad code) rather than serving an open endpoint.
		const apiRouteSecret = yield* Config.option(
			Config.Redacted("API_ROUTE_SECRET"),
		);
		const discordWebhookRelease = yield* Config.option(
			Config.Redacted("DISCORD_WEBHOOK_RELEASE"),
		);
		const discordWebhookPrerelease = yield* Config.option(
			Config.Redacted("DISCORD_WEBHOOK_PRERELEASE"),
		);

		// ANALYTICS_ID is read by the server-side umami event relay.
		// VITE_ANALYTICS_ID is public and inlined into the browser bundle; it
		// falls back to ANALYTICS_ID when only one is configured.
		const analyticsId = yield* Config.String("ANALYTICS_ID").pipe(
			Config.withDefault(""),
		);
		const viteAnalyticsId = yield* Config.String("VITE_ANALYTICS_ID").pipe(
			Config.withDefault(analyticsId),
		);

		// Optional custom hostnames. Omitted until the zone is moved to
		// Cloudflare, so the first deploy works on the workers.dev URL alone.
		const websiteDomain = yield* Config.option(Config.String("WEBSITE_DOMAIN"));
		const websiteAliases = yield* Config.option(
			Config.String("WEBSITE_ALIASES"),
		);
		const aliases = Option.isSome(websiteAliases)
			? websiteAliases.value
					.split(",")
					.map((alias) => alias.trim())
					.filter((alias) => alias.length > 0)
			: [];

		if (isProd && Option.isNone(apiRouteSecret)) {
			yield* Effect.logWarning(
				"API_ROUTE_SECRET is not set; /api/webhook/* will fail closed with 500",
			);
		}

		const domain = Option.isSome(websiteDomain)
			? {
					domain: {
						name: websiteDomain.value,
						...(aliases.length > 0 ? { aliases } : {}),
					},
				}
			: {};

		const env = {
			GITHUB_TOKEN: githubToken,
			...(Option.isSome(apiRouteSecret)
				? { API_ROUTE_SECRET: apiRouteSecret.value }
				: {}),
			...(Option.isSome(discordWebhookRelease)
				? { DISCORD_WEBHOOK_RELEASE: discordWebhookRelease.value }
				: {}),
			...(Option.isSome(discordWebhookPrerelease)
				? { DISCORD_WEBHOOK_PRERELEASE: discordWebhookPrerelease.value }
				: {}),
			ANALYTICS_ID: analyticsId,
			VITE_ANALYTICS_ID: viteAnalyticsId,
		};

		const site = yield* Cloudflare.Website.StaticSite("Site", {
			// Run the app's build from the repo root; this file lives in
			// infra/alchemy. `env` is passed to the build as well as bound to
			// the Worker, so prerendering sees GITHUB_TOKEN.
			cwd: "../..",
			command: "pnpm build",
			outdir: ".output/public",
			// Nitro's cloudflare-module output. Resolved from this directory,
			// like RoyalEstrat's Worker entry.
			main: "../../.output/server/index.mjs",
			dev: {
				command: "pnpm dev",
				cwd: "../..",
			},
			compatibility: {
				date: "2026-11-29",
				// Belt-and-braces for h3's AsyncLocalStorage-backed getEvent().
				// Nitro only uses the runtime AsyncLocalStorage when it sees
				// nodejs_compat at build time (see wrangler.jsonc); otherwise
				// its unenv polyfill does not survive an await and 404/error
				// paths return 500.
				flags: ["nodejs_als"],
			},
			// Honor the app's Cache-Control s-maxage headers at the edge, and
			// keep those entries across deploys.
			cache: {
				enabled: true,
				crossVersionCache: true,
			},
			workersDev: {
				enabled: true,
			},
			...domain,
			env,
		});

		return {
			stage,
			site,
			url: site.url,
		};
	}),
);
