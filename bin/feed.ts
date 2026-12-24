// One-way transport. Only the operator picks a socket, workspace, preview and destination.

import { stat, unlink } from "node:fs/promises";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import { clean, feedPath, lifetime, maxBytes, parseFeed, publish } from "../feed.ts";
import { sample, snapshot } from "./herdr.ts";

const { values: args } = parseArgs({
	options: {
		socket: { type: "string" },
		workspace: { type: "string" },
		label: { type: "string" },
		preview: { type: "string" },
		board: { type: "string" },
		list: { type: "boolean" },
		stdout: { type: "boolean" },
		receive: { type: "boolean" },
		once: { type: "boolean" },
	},
});
const { socket, workspace, label, board } = args;
let written: number | undefined;
async function save(code: string, feed: ReturnType<typeof parseFeed>) {
	written = await publish(code, feed);
}
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
async function run() {
	if (board) feedPath(board);
	if (args.receive) {
		if (!board || socket || args.stdout) throw Error("Use --receive --board CODE");
		for await (const line of createInterface({ input: process.stdin, signal: stop.signal })) {
			if (Buffer.byteLength(line) > maxBytes) throw Error("Frame too large");
			const feed = parseFeed(JSON.parse(line));
			if (Math.abs(Date.now() - feed.at) > lifetime) throw Error("Stale feed or clock skew");
			await save(board, feed);
			if (args.once) return;
		}
		return;
	}
	if (!socket) throw Error("Choose the Herdr API socket with --socket PATH");
	const info = await stat(socket);
	if (!info.isSocket() || info.uid !== process.getuid?.()) throw Error("Expected your own Herdr API socket");
	if (args.list) {
		const s = await snapshot(socket);
		for (const w of s.workspaces) {
			console.log(
				JSON.stringify({
					workspace: w.workspace_id,
					label: clean(w.label),
					panes: s.panes
						.filter((p) => p.workspace_id === w.workspace_id)
						.map((p) => ({ pane: p.pane_id, terminal: p.terminal_id })),
				}),
			);
		}
		return;
	}
	if (!workspace || !label || Boolean(board) === Boolean(args.stdout))
		throw Error("Choose --workspace ID --label NAME and either --board CODE or --stdout");
	do {
		const cur = await stat(socket);
		if (cur.ino !== info.ino || cur.dev !== info.dev)
			throw Error("Herdr restarted. Confirm the workspace and reconnect.");
		const feed = await sample(socket, workspace, label, args.preview);
		if (board) await save(board, feed);
		else process.stdout.write(`${JSON.stringify(feed)}\n`);
		if (args.once) return;
		await wait(2000, undefined, { signal: stop.signal });
	} while (!stop.signal.aborted);
}
try {
	await run();
} catch (error) {
	if (!stop.signal.aborted) {
		console.error(error instanceof SyntaxError ? "Invalid feed" : (error as Error).message);
		process.exitCode = 1;
	}
} finally {
	if (board && !args.once && written !== undefined) {
		const path = feedPath(board);
		if ((await stat(path).catch(() => undefined))?.ino === written) await unlink(path).catch(() => {});
	}
}
