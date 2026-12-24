import {
	arr,
	bool,
	editor,
	int,
	method,
	obj,
	oneOf,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { herdr } from "./plugin.ts";

export const BoardView = herdr.view("board");
const Pane = obj({
	id: str(),
	tab: str(),
	label: str(),
	agent: str(),
	status: oneOf("idle", "working", "blocked", "done", "unknown"),
	preview: str(),
	review: oneOf("free", "mine", "taken"),
});
const Snapshot = obj({
	channel: str(),
	name: str(),
	at: int(),
	panes: arr(Pane),
	state: oneOf("offline", "live", "stale", "invalid"),
});
export type Snapshot = Static<typeof Snapshot>;
export const Board = herdr.thing("board", {
	version: 1,
	make: { atLeast: editor },
	methods: {
		snapshot: method(obj({}), Snapshot),
		review: method(obj({ id: str({ max: 160 }), take: bool() }), Snapshot),
	},
	ticks: {
		read: { label: messages.message("read"), gives: ["snapshot"], atLeast: viewer, for: "people" },
		discuss: { label: messages.message("review"), gives: ["read", "review"], atLeast: participant, for: "people" },
	},
});
