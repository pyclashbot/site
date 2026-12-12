import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import Footer from "@/components/Footer";
import Hero from "@/components/Hero";
import { ReleasesTable } from "@/components/ReleasesTable";
import {
	Pagination,
	PaginationContent,
	PaginationItem,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CACHE_HEADERS } from "@/lib/cache";
import { getLatestRelease, listReleasesForTab } from "@/lib/github";
import { canonical } from "@/lib/seo";

const STALE_TIME = 5 * 60 * 1000; // 5 minutes

export const Route = createFileRoute("/releases/")({
	head: () => ({
		meta: [
			{ title: "Downloads - py-clash-bot" },
			{
				name: "description",
				content:
					"Download the latest py-clash-bot release for Windows and macOS.",
			},
		],
		links: [{ rel: "canonical", href: canonical("/releases") }],
	}),
	validateSearch: (
		search,
	): { tab?: "stable" | "prerelease"; page?: number } => ({
		tab:
			search.tab === "prerelease"
				? "prerelease"
				: search.tab === "stable"
					? "stable"
					: undefined,
		page:
			search.page === undefined ? undefined : Number(search.page) || undefined,
	}),
	staleTime: STALE_TIME,
	headers: () => ({ "Cache-Control": CACHE_HEADERS.FREQUENT }),
	loaderDeps: ({ search }) => ({
		tab: search.tab ?? "stable",
		page: search.page ?? 1,
	}),
	loader: async ({ deps }) => {
		const [latest, paginated] = await Promise.all([
			getLatestRelease(),
			listReleasesForTab(deps.tab, deps.page),
		]);
		return { latest, ...paginated };
	},
	component: ReleasesPage,
});

function ReleasesPage() {
	const { latest, releases, pagination } = Route.useLoaderData();
	const { tab = "stable", page = 1 } = Route.useSearch();
	const navigate = useNavigate();

	const handleTabChange = (value: string) => {
		navigate({
			to: "/releases",
			search: { tab: value as "stable" | "prerelease", page: 1 },
		});
	};

	const handleReleaseClick = (tag: string) => {
		navigate({
			to: "/releases/$tag",
			params: { tag },
		});
	};

	return (
		<>
			<Hero
				assets={latest.assets}
				version={latest.tag_name}
				publishedAt={latest.published_at}
				tagName={latest.tag_name}
				showDetails
			/>

			<h2 className="mb-4 font-bold text-2xl text-foreground tracking-tight">
				Release History
			</h2>

			<Tabs value={tab} onValueChange={handleTabChange}>
				<TabsList className="mb-6">
					<TabsTrigger value="stable">Stable</TabsTrigger>
					<TabsTrigger value="prerelease">Pre-releases</TabsTrigger>
				</TabsList>

				<TabsContent value={tab}>
					{releases.length === 0 ? (
						<p className="py-8 text-center text-muted-foreground">
							No {tab === "prerelease" ? "pre-releases" : "stable releases"}{" "}
							found.
						</p>
					) : (
						<ReleasesTable
							releases={releases}
							onReleaseClick={handleReleaseClick}
						/>
					)}
				</TabsContent>
			</Tabs>

			{(pagination.hasNextPage || page > 1) && (
				<Pagination className="mt-8">
					<PaginationContent>
						{page > 1 && (
							<PaginationItem>
								<Link to="/releases" search={{ tab, page: page - 1 }}>
									<PaginationPrevious className="cursor-pointer" />
								</Link>
							</PaginationItem>
						)}

						<PaginationItem>
							<span className="px-4 text-muted-foreground text-sm">{page}</span>
						</PaginationItem>

						{pagination.hasNextPage && (
							<PaginationItem>
								<Link to="/releases" search={{ tab, page: page + 1 }}>
									<PaginationNext className="cursor-pointer" />
								</Link>
							</PaginationItem>
						)}
					</PaginationContent>
				</Pagination>
			)}

			<Footer />
		</>
	);
}
