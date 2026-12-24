// Feed files are private to the Pi server account. Only a fixed projection reaches Pi.

import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Snapshot } from "./contract.ts";

export const lifetime = 12000;
export const maxBytes = 128 * 1024;
type Pane = Omit<Snapshot["panes"][number], "review">;
export type Feed = { name: string; at: number; panes: Pane[] };
const directory = () => join(homedir(), ".local", "state", "pi-herdr");
export function feedPath(channel: string) {
	if (!/^[a-f0-9]{32}$/.test(channel)) throw Error("Invalid board code");
	return join(directory(), `${channel}.json`);
}
export function clean(s: unknown, max = 96): string {
	if (typeof s !== "string") return "";
	return Array.from(s.replace(/[^\P{Cc}\n\t]|\p{Cf}/gu, ""))
		.slice(0, max)
		.join("");
}
export function statusOf(s: unknown): Pane["status"] {
	return s === "idle" || s === "working" || s === "blocked" || s === "done" ? s : "unknown";
}
export function parseFeed(value: unknown): Feed {
	if (!value || typeof value !== "object") throw Error("Invalid feed");
	const s = value as Record<string, unknown>;
	if (!Number.isSafeInteger(s.at) || !Array.isArray(s.panes) || s.panes.length > 128 || !clean(s.name))
		throw Error("Invalid workspace");
	const ids = new Set<string>();
	const panes = s.panes.map((p): Pane => {
		if (!p || typeof p.id !== "string" || !p.id || p.id.length > 160 || clean(p.id, 160) !== p.id || ids.has(p.id))
			throw Error("Invalid pane");
		ids.add(p.id);
		return {
			id: p.id,
			tab: clean(p.tab),
			label: clean(p.label),
			agent: clean(p.agent),
			status: statusOf(p.status),
			preview: clean(p.preview, 4096),
		};
	});
	return { name: clean(s.name), at: s.at as number, panes };
}

export async function publish(channel: string, input: Feed) {
	const path = feedPath(channel);
	const data = JSON.stringify(parseFeed(input));
	if (Buffer.byteLength(data) > maxBytes) throw Error("Feed too large");
	await mkdir(directory(), { recursive: true, mode: 0o700 });
	const temp = `${path}.${randomUUID()}`;
	try {
		const file = await open(temp, "wx", 0o600);
		let inode: number;
		try {
			await file.writeFile(data);
			inode = (await file.stat()).ino;
		} finally {
			await file.close();
		}
		await rename(temp, path);
		return inode;
	} finally {
		await rm(temp, { force: true });
	}
}

export async function loadFeed(channel: string): Promise<Feed> {
	const file = await open(feedPath(channel), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const stat = await file.stat();
		if (!stat.isFile() || stat.size > maxBytes || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())
			throw Error("Unsafe feed");
		return parseFeed(JSON.parse(await file.readFile("utf8")));
	} finally {
		await file.close();
	}
}
