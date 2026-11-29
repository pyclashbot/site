import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Stage } from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

/**
 * pyclashbot.app: one StaticSite Worker on Cloudflare, sharing RoyalEstrat's
 * account-level `alchemy-state-store`.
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

		const githubToken = yield* Config.Redacted("GITHUB_TOKEN");
		if (Redacted.value(githubToken).trim().length === 0) {
			return yield* Effect.die(new Error("GITHUB_TOKEN is empty"));
		}

		const secret = (name: string) => Config.option(Config.Redacted(name));
		const apiRouteSecret = yield* secret("API_ROUTE_SECRET");
		const discordRelease = yield* secret("DISCORD_WEBHOOK_RELEASE");
		const discordPrerelease = yield* secret("DISCORD_WEBHOOK_PRERELEASE");

		const analyticsId = yield* Config.String("ANALYTICS_ID").pipe(
			Config.withDefault(""),
		);
		const viteAnalyticsId = yield* Config.String("VITE_ANALYTICS_ID").pipe(
			Config.withDefault(analyticsId),
		);

		const websiteDomain = yield* Config.option(Config.String("WEBSITE_DOMAIN"));
		const websiteAliases = yield* Config.option(
			Config.String("WEBSITE_ALIASES"),
		);
		const aliases = Option.getOrElse(websiteAliases, () => "")
			.split(",")
			.map((alias) => alias.trim())
			.filter(Boolean);

		if (isProd && Option.isNone(apiRouteSecret)) {
			yield* Effect.logWarning("API_ROUTE_SECRET unset; webhooks fail closed");
		}

		const optional = (
			name: string,
			value: Option.Option<Redacted.Redacted<string>>,
		) => (Option.isSome(value) ? { [name]: value.value } : {});

		const site = yield* Cloudflare.Website.StaticSite("Site", {
			cwd: "../..",
			command: "pnpm build",
			outdir: ".output/public",
			main: "../../.output/server/index.mjs",
			dev: { command: "pnpm dev", cwd: "../.." },
			compatibility: {
				date: "2026-11-29",
				// Nitro only uses the runtime AsyncLocalStorage when it sees
				// nodejs_compat at build time (wrangler.jsonc).
				flags: ["nodejs_als"],
			},
			cache: { enabled: true, crossVersionCache: true },
			workersDev: { enabled: true },
			...Option.match(websiteDomain, {
				onNone: () => ({}),
				onSome: (name) => ({
					domain: { name, ...(aliases.length > 0 ? { aliases } : {}) },
				}),
			}),
			env: {
				GITHUB_TOKEN: githubToken,
				ANALYTICS_ID: analyticsId,
				VITE_ANALYTICS_ID: viteAnalyticsId,
				...optional("API_ROUTE_SECRET", apiRouteSecret),
				...optional("DISCORD_WEBHOOK_RELEASE", discordRelease),
				...optional("DISCORD_WEBHOOK_PRERELEASE", discordPrerelease),
			},
		});

		return { stage, site, url: site.url };
	}),
);
