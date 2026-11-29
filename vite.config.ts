import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

const ReactCompilerConfig = {};

export default defineConfig({
	plugins: [
		tsConfigPaths(),
		tanstackStart({
			customViteReactPlugin: true,
			// Nitro's Cloudflare Worker output. Alchemy uploads
			// .output/server/index.mjs with .output/public as static assets.
			target: "cloudflare-module",
			prerender: {
				enabled: true,
				// Emit `license.html` rather than `license/index.html`, so
				// Cloudflare's asset layer serves `/license` directly instead
				// of redirecting to `/license/`.
				autoSubfolderIndex: false,
				crawlLinks: true,
			},
			sitemap: {
				enabled: true,
				host: "https://pyclashbot.app",
			},
		}),
		tailwindcss(),
		react({
			babel: {
				plugins: [["babel-plugin-react-compiler", ReactCompilerConfig]],
			},
		}),
	],
	resolve: {
		alias: {
			"@": resolve(__dirname, "./src"),
		},
	},
});
