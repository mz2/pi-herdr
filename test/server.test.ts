import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { unlink } from "node:fs/promises";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { project, type SnapshotWire } from "../bin/herdr.ts";
import { Board } from "../contract.ts";
import { feedPath, loadFeed, parseFeed, publish } from "../feed.ts";
import { herdr } from "../plugin.ts";
import server, { channelFor, readers } from "../server.ts";

const source: SnapshotWire = {
	workspaces: [
		{ workspace_id: "w1", label: "Build" },
		{ workspace_id: "w2", label: "Other" },
	],
	tabs: [
		{ workspace_id: "w1", tab_id: "t1", label: "main" },
		{ workspace_id: "w2", tab_id: "t2", label: "Private" },
	],
	panes: [
		{ workspace_id: "w1", tab_id: "t1", pane_id: "p", agent_status: "blocked", agent: "Pi", terminal_id: "term1" },
		{
			workspace_id: "w2",
			tab_id: "t2",
			pane_id: "other",
			agent_status: "done",
			agent: "Private",
			terminal_id: "term2",
		},
	],
};
const feed = project(source, "w1", "Build");
it("filters by workspace, minimizes fields and verifies the label", () => {
	const sample = project(source, "w1", "Build", new Map([["term2", "Private"]]));
	assert.equal(sample.panes.length, 1);
	assert.equal(sample.panes[0].preview, "");
	assert.doesNotMatch(JSON.stringify(sample), /Private|term1/);
	assert.throws(() => project(source, "w1", "Other"));
	assert.throws(() => project(source, "w3", "Missing"));
	assert.throws(() => parseFeed({ ...sample, panes: [...sample.panes, ...sample.panes] }));
	assert.throws(() => feedPath("../config"));
});
it("expires stale feeds, isolates reviews and rejects a takeover", async () => {
	let time = feed.at;
	const read = readers(
		async () => ({ ...feed, at: time }),
		() => time,
	);
	const mark = { id: feed.panes[0].id, take: true };
	assert.equal((await read("a", "first", mark)).panes[0].review, "mine");
	assert.equal((await read("a", "second", mark)).panes[0].review, "taken");
	assert.equal((await read("a", "second", { ...mark, take: false })).panes[0].review, "taken");
	assert.equal((await read("b", "first")).panes[0].review, "free");
	assert.equal((await read("a", undefined)).panes.length, 0);
	time += 301000;
	assert.equal((await read("a", "second")).panes[0].review, "free");
	const stale = await readers(
		async () => feed,
		() => time,
	)("a", "first");
	assert.equal(stale.state, "stale");
	assert.deepEqual(stale.panes, []);
	assert.notEqual(channelFor("session-a", "one"), channelFor("session-b", "one"));
});
it("round-trips an opt-in preview through a private file", async () => {
	const code = randomBytes(16).toString("hex");
	const selected = project(source, "w1", "Build", new Map([["term1", "line\n\u0000test"]]));
	await publish(code, selected);
	try {
		assert.equal((await loadFeed(code)).panes[0].preview, "line\ntest");
	} finally {
		await unlink(feedPath(code));
	}
});
it("Pi grants a Viewer only reads and shares reviews between people on the same board", async () => {
	const k = await kindServer(
		{ name: herdr.name, root: fileURLToPath(new URL("../", import.meta.url)), server },
		Board,
		context,
	);
	try {
		const board = await k.thingIn(k.pi);
		const ann = await k.person("Ann"),
			sam = await k.person("Sam");
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "participant");
		await k.role(k.pi, board, { kind: "person", person: sam.person }, "viewer");
		const code = channelFor(k.pi, board);
		await publish(code, { ...feed, at: Date.now() });
		try {
			await k.holding(ann, k.pi, board, async (ref, ctx) => {
				const result = await ref.review!({ id: feed.panes[0].id, take: true }, ctx);
				assert.equal(result.panes[0].review, "mine");
			});
			await k.holding(sam, k.pi, board, async (ref, ctx) => {
				assert.equal(ref.review, undefined);
				assert.equal((await ref.snapshot!({}, ctx)).panes[0].review, "taken");
			});
			const other = await k.thingIn(k.pi);
			await k.role(k.pi, other, { kind: "person", person: sam.person }, "viewer");
			await k.holding(sam, k.pi, other, async (ref, ctx) => {
				assert.equal((await ref.snapshot!({}, ctx)).state, "offline");
			});
		} finally {
			await unlink(feedPath(code));
		}
	} finally {
		await k.close();
	}
});
