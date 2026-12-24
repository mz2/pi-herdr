import { createHash } from "node:crypto";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Board, type Snapshot } from "./contract.ts";
import { type Feed, lifetime, loadFeed } from "./feed.ts";

export function channelFor(workspace: string, thing: string) {
	return createHash("sha256")
		.update(JSON.stringify([workspace, thing]))
		.digest("hex")
		.slice(0, 32);
}

// A review is an ephemeral coordination signal, never a lock on a Herdr terminal.
export function readers(load: (channel: string) => Promise<Feed> = loadFeed, now = Date.now) {
	const reviews = new Map<string, { person: string; until: number }>();
	return async (
		channel: string,
		person: string | undefined,
		request?: { id: string; take: boolean },
	): Promise<Snapshot> => {
		const blank = { channel, name: "", at: 0, panes: [] };
		if (!person) return { ...blank, state: "offline" };
		let feed: Feed;
		try {
			feed = await load(channel);
		} catch (error) {
			return { ...blank, state: (error as NodeJS.ErrnoException).code === "ENOENT" ? "offline" : "invalid" };
		}
		const time = now();
		for (const [key, value] of reviews) if (value.until <= time) reviews.delete(key);
		if (feed.at > time + 2000 || time - feed.at > lifetime) return { ...blank, state: "stale" };
		return {
			channel,
			name: feed.name,
			at: feed.at,
			state: "live",
			panes: feed.panes.map((pane) => {
				const key = JSON.stringify([channel, pane.id, pane.status]);
				const owner = reviews.get(key)?.person;
				if (request?.id === pane.id && (!owner || owner === person)) {
					if (request.take) reviews.set(key, { person, until: time + 5 * 60 * 1000 });
					else reviews.delete(key);
				}
				const reviewer = reviews.get(key)?.person;
				return { ...pane, review: reviewer === person ? "mine" : reviewer ? "taken" : "free" };
			}),
		};
	};
}

export default defineFacet((host) => {
	const read = readers();
	thingServer(host, Board, {
		implement: ({ thing, workspace, caller }) => {
			const channel = channelFor(workspace, thing);
			const person = caller.kind === "person" ? caller.person : undefined;
			return { snapshot: () => read(channel, person), review: (request) => read(channel, person, request) };
		},
	});
});
