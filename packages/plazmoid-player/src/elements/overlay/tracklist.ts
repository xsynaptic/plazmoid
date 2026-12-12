import type { CuePoint, PlayerStore, QueuedTrack } from '@xsynaptic/plazmoid-core';

import {
	bind,
	currentCue,
	displayedDetail,
	displayedTrack,
	isLoaded,
} from '@xsynaptic/plazmoid-core';
import {
	appendOnce,
	PzmBaseElement,
	requireChild,
	requireChildren,
	template,
} from '@xsynaptic/plazmoid-ui/element';

import type { RenderMetadata } from '#lib/metadata-cell.ts';
import type { PlayerIcons } from '#types.ts';

import { playerContext } from '#elements/player-context.ts';
import { clonePlayingIcon } from '#lib/icons.ts';
import { writeMetadataCell } from '#lib/metadata-cell.ts';

interface CueRow {
	button: HTMLButtonElement;
	cue: CuePoint;
	metadataTrack: QueuedTrack | undefined;
	node: HTMLLIElement;
}

interface MarksView {
	current: CuePoint | undefined;
	isLoaded: boolean;
}

const cueOfButton = new WeakMap<Element, CuePoint>();

const renderList = template('<ol class="pzm-overlay-cue-list"></ol>', HTMLOListElement);

const renderRow = template(
	/* HTML */ `
		<li>
			<button class="pzm-overlay-cue" type="button">
				<span class="pzm-overlay-cue-time"></span
				><span class="pzm-overlay-cue-head"><span class="pzm-overlay-cue-title"></span></span
				><span class="pzm-overlay-cue-artist"></span>
			</button>
		</li>
	`,
	HTMLLIElement,
);

export class PlayerTracklist extends PzmBaseElement {
	readonly #list = renderList();

	protected connect(signal: AbortSignal): void {
		const { formatClock, icons, renderCueMetadata, store } = playerContext(this);
		const list = this.#list;
		let rows: Array<CueRow> = [];

		appendOnce(this, list);
		list.addEventListener(
			'click',
			(event) => {
				const button = event.target instanceof Element ? event.target.closest('button') : undefined;
				const cue = button ? cueOfButton.get(button) : undefined;

				if (cue) store.getState().seek(cue.startSeconds);
			},
			{ signal },
		);
		bind(
			store,
			selectCuePoints,
			(cuePoints) => {
				rows = (cuePoints ?? []).map((cue) => renderCue(cue, icons, formatClock));
				list.replaceChildren(...rows.map(({ node }) => node));
				applyMarks(rows, selectMarks(store.getState()));
				if (renderCueMetadata) {
					applyMetadata(rows, displayedTrack(store.getState()), renderCueMetadata);
				}
			},
			signal,
		);
		// A track refreshed in place keeps its cue rows, so only their cells are drawn again
		if (renderCueMetadata) {
			bind(
				store,
				(state) => ({ track: displayedTrack(state) }),
				({ track }) => {
					applyMetadata(rows, track, renderCueMetadata);
				},
				signal,
			);
		}
		bind(
			store,
			selectMarks,
			(marks) => {
				applyMarks(rows, marks);
			},
			signal,
		);
	}
}

function applyMarks(rows: ReadonlyArray<CueRow>, marks: MarksView): void {
	for (const { button, cue } of rows) {
		button.disabled = !marks.isLoaded;

		button.setAttribute('aria-current', String(cue === marks.current));
	}
}

function applyMetadata(
	rows: ReadonlyArray<CueRow>,
	track: QueuedTrack | undefined,
	render: RenderMetadata<[CuePoint, QueuedTrack]>,
): void {
	for (const row of rows) {
		if (row.metadataTrack === track) continue;

		row.metadataTrack = track;
		writeMetadataCell(row.button, track ? render(row.cue, track) : undefined);
	}
}

function renderCue(
	cue: CuePoint,
	icons: PlayerIcons,
	formatClock: (seconds: number) => string,
): CueRow {
	const node = renderRow();
	const button = requireChild(node, 'button', HTMLButtonElement);
	const [time, , title, artist] = requireChildren(node, 'span', 4, HTMLSpanElement);

	cueOfButton.set(button, cue);
	title.after(clonePlayingIcon(icons));
	time.textContent = formatClock(cue.startSeconds);
	title.textContent = cue.title;

	if (cue.artistLine === '') artist.remove();
	else artist.textContent = cue.artistLine;

	return { button, cue, metadataTrack: undefined, node };
}

function selectCuePoints(state: PlayerStore): ReadonlyArray<CuePoint> | undefined {
	return displayedDetail(state)?.cuePoints;
}

function selectMarks(state: PlayerStore): MarksView {
	return { current: currentCue(state), isLoaded: isLoaded(state) };
}
