import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import { clean, type Feed, statusOf } from "../feed.ts";

type RawPane = {
	workspace_id: string;
	pane_id: string;
	tab_id: string;
	terminal_id: string;
	agent_status: string;
	label?: string;
	agent?: string;
	display_agent?: string;
};
export type SnapshotWire = {
	workspaces: { workspace_id: string; label: string }[];
	tabs: { workspace_id: string; tab_id: string; label: string }[];
	panes: RawPane[];
};
type Response = {
	snapshot?: SnapshotWire;
	read?: { workspace_id: string; pane_id: string; tab_id: string; text: string };
};

// Private protocol adapter. No general-purpose RPC or client-controlled command.
function query(
	path: string,
	method: "session.snapshot" | "pane.read",
	params: Record<string, unknown>,
): Promise<Response> {
	return new Promise((resolve, reject) => {
		const socket = createConnection(path);
		const close = () => socket.destroy();
		const fail = () => {
			clearTimeout(timer);
			close();
			reject(Error("Herdr did not return a valid response"));
		};
		const timer = setTimeout(fail, 4000);
		socket.on("error", fail).on("end", fail);
		socket.once("connect", () => socket.write(`${JSON.stringify({ id: "pi-herdr", method, params })}\n`));
		let buffer = "";
		socket.setEncoding("utf8");
		socket.on("data", (chunk) => {
			buffer += chunk;
			if (buffer.length > 4_194_304) return fail();
			const newline = buffer.indexOf("\n");
			if (newline < 0) return;
			try {
				const response = JSON.parse(buffer.slice(0, newline));
				if (response.id !== "pi-herdr" || !response.result) return fail();
				clearTimeout(timer);
				close();
				resolve(response.result);
			} catch {
				fail();
			}
		});
	});
}

export async function snapshot(socket: string) {
	const result = await query(socket, "session.snapshot", {});
	if (!result.snapshot) throw Error("Herdr needs session.snapshot");
	return result.snapshot;
}

export function project(
	source: SnapshotWire,
	workspace: string,
	label: string,
	previews = new Map<string, string>(),
): Feed {
	const match = source.workspaces.find((w) => w.workspace_id === workspace);
	if (!match || match.label !== label) throw Error("Workspace missing or renamed. Check --list.");
	const tabs = new Map(source.tabs.filter((t) => t.workspace_id === workspace).map((t) => [t.tab_id, clean(t.label)]));
	const panes = source.panes
		.filter((p) => p.workspace_id === workspace && tabs.has(p.tab_id))
		.map((p) => ({
			// An opaque identity for a terminal, not a handle a viewer can pass to Herdr.
			id: createHash("sha256")
				.update(JSON.stringify([workspace, p.tab_id, p.pane_id, p.terminal_id]))
				.digest("hex")
				.slice(0, 24),
			label: clean(p.label) || clean(p.pane_id),
			tab: tabs.get(p.tab_id) ?? "",
			agent: clean(p.display_agent) || clean(p.agent) || "Terminal",
			status: statusOf(p.agent_status),
			preview: previews.get(p.terminal_id) ?? "",
		}));
	return { name: clean(match.label), at: Date.now(), panes };
}

export async function sample(socket: string, workspace: string, label: string, terminal?: string) {
	const before = await snapshot(socket);
	const result = project(before, workspace, label);
	if (!terminal) return result;
	const pane = before.panes.find((p) => p.workspace_id === workspace && p.terminal_id === terminal);
	if (!pane) return result;
	const { read } = await query(socket, "pane.read", {
		pane_id: pane.pane_id,
		source: "visible",
		format: "text",
		strip_ansi: true,
		lines: 12,
	});
	const after = await snapshot(socket);
	const previews = new Map<string, string>();
	if (
		read?.pane_id === pane.pane_id &&
		read.tab_id === pane.tab_id &&
		read.workspace_id === workspace &&
		after.panes.some(
			(p) =>
				p.workspace_id === workspace &&
				p.terminal_id === terminal &&
				p.tab_id === pane.tab_id &&
				p.pane_id === pane.pane_id,
		)
	) {
		previews.set(terminal, clean(read.text.trimEnd().split("\n").slice(-12).join("\n").slice(-4096), 4096));
	}
	return project(after, workspace, label, previews);
}
