import { defineFacet, idOf, PI_WORKSPACE, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	appView,
	plugin,
	TerminalIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import css from "./board.module.css";
import { Board, BoardView, type Snapshot } from "./contract.ts";
import { messages } from "./messages.ts";
import { app } from "./plugin.ts";

const pane = plugin("mz2.herdr").sidePart<undefined>("companion");
const title = messages.message("title");
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, Board, {
		title: messages.message("board"),
		icon: TerminalIcon,
		views: [
			{
				id: BoardView,
				title,
				area: "main",
				component: BoardPage,
				read: [],
			},
		],
	});
	appView(self, { id: app, title, icon: TerminalIcon, component: Dashboard });
	self.contribute(SessionParts, [sidePart({ token: pane, title, icon: TerminalIcon, component: Companion })]);
});

function Dashboard({ path }: AppProps) {
	const place = path.at(-1);
	return (
		<Collection
			key={place?.workspace ?? PI_WORKSPACE}
			workspace={place?.workspace ?? PI_WORKSPACE}
			name={place?.name ?? "Global"}
		/>
	);
}

function Companion({ session }: SidePartProps<undefined>) {
	return <Collection key={session} workspace={session} name="This session" />;
}

function Collection({ workspace, name }: { workspace: WorkspaceId; name: string }) {
	const boards = useThings(workspace, { kind: Board, from: "here" });
	const rows = boards.kind === "ready" ? boards.rows.filter((r) => r.letIn && !r.hidden && r.available) : [];
	return (
		<div className={css.surface}>
			<header className={css.top}>
				<strong>Herdr</strong>
				<span>{name}</span>
			</header>
			{boards.kind === "loading" ? (
				<p>Loading boards…</p>
			) : boards.kind !== "ready" ? (
				<p>Boards unavailable.</p>
			) : rows.length === 0 ? (
				<div className={css.empty}>
					<strong>No boards here</strong>
					<p>In Coding, open this place’s Settings → New here → Herdr board. Return here for the pairing code.</p>
				</div>
			) : (
				rows.map((row) => <Linked key={row.thing} workspace={workspace} id={idOf(Board, row)} name={row.name} />)
			)}
		</div>
	);
}

type BoardProps = ThingViewProps<typeof Board, []>;
function Linked({
	workspace,
	id,
	name,
}: {
	workspace: WorkspaceId;
	id: BoardProps["thing"] | undefined;
	name: string;
}) {
	const hold = useThing(Board, workspace, id, []);
	if (hold.kind !== "ready") return null;
	return <Monitor held={hold.held} name={name} />;
}
function BoardPage({ held, thing, workspace }: BoardProps) {
	return (
		<div className={css.surface}>
			<Monitor key={JSON.stringify([workspace, thing])} held={held} name="Herdr" />
		</div>
	);
}

const states = { idle: "Idle", working: "Working", blocked: "Needs input", done: "Done", unknown: "Open" };
const order = { blocked: 0, working: 1, done: 2, idle: 3, unknown: 4 };
function Monitor({ held, name }: { held: BoardProps["held"]; name: string }) {
	const read = held.can.read;
	const discuss = held.can.discuss;
	const { overlap, error } = useAction(held);
	const seq = useRef(0);
	const writing = useRef(false);
	const [data, setData] = useState<Snapshot>();
	const [filter, setFilter] = useState(false);
	const [opened, setOpened] = useState("");
	const [pending, setPending] = useState(false);
	useEffect(() => {
		if (!read) return;
		let active = true;
		let timer: ReturnType<typeof setTimeout>;
		const refresh = async () => {
			if (!writing.current) {
				const tick = ++seq.current;
				const result = await overlap((ctx) => read.snapshot({}, ctx));
				if (active && seq.current === tick) setData(result.kind === "done" ? result.value : undefined);
			}
			if (active) timer = setTimeout(refresh, 2000);
		};
		void refresh();
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [read, overlap]);
	useEffect(() => {
		if (!data || data.state !== "live") return;
		const timer = setTimeout(() => setData({ ...data, state: "stale", name: "", panes: [] }), 12000);
		return () => clearTimeout(timer);
	}, [data]);
	if (!read) return null;
	if (!data) return <p>{error ?? "Connecting to Herdr…"}</p>;
	const live = data.state === "live";
	const blocked = data.panes.filter((p) => p.status === "blocked").length;
	const rows = data.panes
		.filter((p) => !filter || p.status === "blocked")
		.sort((a, b) => order[a.status] - order[b.status]);
	async function take(id: string, want: boolean) {
		if (!discuss || writing.current) return;
		writing.current = true;
		const tick = ++seq.current;
		setPending(true);
		const result = await overlap((ctx) => discuss.review({ id, take: want }, ctx));
		writing.current = false;
		if (seq.current === tick && result.kind === "done") setData(result.value);
		setPending(false);
	}
	return (
		<section className={css.board} aria-label={name}>
			<header className={css.title}>
				<div>
					<small>{name}</small>
					<h2>{live ? data.name : "Connect a workspace"}</h2>
				</div>
				<span className={css.status} data-state={data.state}>
					{live ? "Live" : data.state}
				</span>
			</header>
			{live ? (
				<>
					<div className={css.filters}>
						<button type="button" aria-pressed={!filter} onClick={() => setFilter(false)}>
							All panes · {data.panes.length}
						</button>
						<button type="button" aria-pressed={filter} onClick={() => setFilter(true)}>
							Needs input · {blocked}
						</button>
					</div>
					{rows.length === 0 ? (
						<p className={css.notice}>{filter ? "Nobody is waiting for input." : "No open panes."}</p>
					) : null}
					{rows.map((p) => (
						<article key={p.id} className={css.row}>
							<div className={css.line}>
								<div className={css.identity}>
									<strong>{p.agent}</strong>
									<span>
										Tab {p.tab} · {p.label}
									</span>
								</div>
								<span className={css.status} data-state={p.status}>
									{states[p.status]}
								</span>
							</div>
							<div className={css.actions}>
								{p.preview ? (
									<button
										type="button"
										aria-expanded={opened === p.id}
										onClick={() => setOpened(opened === p.id ? "" : p.id)}
									>
										{opened === p.id ? "Hide preview" : "Show preview"}
									</button>
								) : null}
								{p.review === "taken" ? (
									<span>Under review by a teammate</span>
								) : discuss ? (
									<button
										type="button"
										disabled={pending}
										onClick={() => void take(p.id, p.review !== "mine")}
									>
										{p.review === "mine" ? "Release review" : "I’ll review"}
									</button>
								) : null}
							</div>
							{p.preview && opened === p.id ? <pre className={css.preview}>{p.preview}</pre> : null}
						</article>
					))}
					<footer className={css.notice}>
						Read-only terminals · {discuss ? "Review markers expire after 5 minutes" : "Viewer"}
					</footer>
				</>
			) : (
				<div className={css.empty}>
					<p>
						{data.state === "invalid"
							? "Check the feed format and file permissions."
							: data.state === "stale"
								? "Updates stopped. Reconnect the publisher."
								: "Share this code with the person running the Herdr publisher."}
					</p>
					<code>{data.channel}</code>
					<p>Only publish panes everyone with access to this board may see.</p>
				</div>
			)}
			{error ? <p role="alert">{error}</p> : null}
		</section>
	);
}
