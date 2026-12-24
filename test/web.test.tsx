import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Board, BoardView, type Snapshot } from "../contract.ts";
import web from "../web.tsx";

function Page() {
	return <PageView current page={usePageView()} />;
}
it("renders a live board and drops review controls on a role downgrade", async () => {
	const pi = ids.workspace("pi");
	const board = ids.thing("one", Board);
	const data: Snapshot = {
		channel: "a".repeat(32),
		name: "Build",
		at: Date.now(),
		state: "live",
		panes: [
			{
				id: "one",
				label: "Docs",
				tab: "1",
				agent: "Pi",
				status: "blocked",
				preview: "Build finished",
				review: "free",
			},
		],
	};
	const page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: board, kind: Board.name, name: "Dev", ticks: ["read", "discuss"] }],
			},
			serve: [
				standIn(Board, () => ({
					snapshot: async () => data,
					review: async ({ take }) => ({
						...data,
						panes: data.panes.map((p) => ({ ...p, review: take ? ("mine" as const) : ("free" as const) })),
					}),
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "mz2.herdr", facet: web }],
			address: `/w/${pi}/t/${board}?view=${BoardView}`,
		},
		ctx,
	);
	try {
		page.render(<Page />);
		await page.user.click(await page.screen.findByRole("button", { name: "Show preview" }));
		await page.screen.findByText("Build finished");
		await page.user.click(await page.screen.findByRole("button", { name: "I’ll review" }));
		await page.screen.findByText("Release review");
		page.behavior.setTicks(board, ["read"]);
		await waitFor(() => assert.ok(page.screen.queryByText("Release review") === null));
		page.behavior.setTicks(board, []);
		await waitFor(() => assert.ok(page.screen.queryByText("Build finished") === null));
	} finally {
		await page.close(ctx);
	}
});
