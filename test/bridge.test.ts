import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rmdir } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { sample } from "../bin/herdr.ts";

it("only reads the selected terminal and drops previews when the terminal is replaced", async () => {
	const directory = await mkdtemp(join(tmpdir(), "ph-"));
	const path = join(directory, "api.sock");
	const workspace = { workspace_id: "w1", label: "Demo" };
	const tab = { ...workspace, tab_id: "t1" };
	const pane = { ...tab, pane_id: "p1", terminal_id: "term1", agent_status: "working" };
	const methods: string[] = [];
	let replace = false;
	const server = createServer((client) => {
		client.once("data", (chunk) => {
			const { id, method, params } = JSON.parse(chunk.toString());
			methods.push(method);
			const respond = (result: unknown) => client.end(`${JSON.stringify({ id, result })}\n`);
			if (method === "session.snapshot") {
				respond({ snapshot: { workspaces: [workspace], tabs: [tab], panes: [pane] } });
				return;
			}
			assert.equal(method, "pane.read");
			assert.deepEqual(params, { pane_id: "p1", source: "visible", format: "text", strip_ansi: true, lines: 12 });
			if (replace) pane.terminal_id = "term2";
			respond({ read: { ...pane, text: Array.from({ length: 15 }, (_, i) => String(i)).join("\n") } });
		});
	});
	server.listen(path);
	await once(server, "listening");
	try {
		const read = (terminal?: string) => sample(path, "w1", "Demo", terminal);
		assert.equal((await read()).panes[0].preview, "");
		assert.equal((await read("other")).panes[0].preview, "");
		assert.deepEqual(methods, ["session.snapshot", "session.snapshot"]);
		assert.equal((await read("term1")).panes[0].preview, "3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14");
		replace = true;
		assert.equal((await read("term1")).panes[0].preview, "");
		assert.equal(methods.filter((m) => m === "pane.read").length, 2);
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await rmdir(directory);
	}
});
