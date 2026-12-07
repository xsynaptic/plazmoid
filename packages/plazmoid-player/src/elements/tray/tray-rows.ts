import type { QueuedTrack } from '@xsynaptic/plazmoid-core';

import type { PlayerContext } from '#elements/player-context.ts';
import type { PlayerIcons, PlayerLabels } from '#types.ts';

import { formatTemplate } from '#lib/format.ts';
import { cloneIcon, clonePlayingIcon } from '#lib/icons.ts';
import { keyedChildren } from '#lib/keyed-children.ts';
import { writeMetadataCell } from '#lib/metadata-cell.ts';
import { requireChild, requireChildren, template } from '#lib/render.ts';
import { renderSonicButton, writeLabel } from '#lib/sonic-button.ts';
import { writeText } from '#lib/write-text.ts';

interface RowEntry {
	isCurrent: boolean;
	isMovable: boolean;
	track: QueuedTrack;
}

export interface RowPress {
	button: HTMLButtonElement;
	control: 'handle' | 'menu' | 'pick' | 'remove';
	queueId: string;
	signal: AbortSignal;
}

interface TrayChild {
	lifetime: AbortController;
	node: HTMLLIElement;
	update: (entry: RowEntry) => void;
}

interface RowRender {
	icons: PlayerIcons;
	isMenuShown: boolean;
	labels: PlayerLabels;
	renderTrackMetadata: PlayerContext['renderTrackMetadata'];
}

interface TrayListView {
	currentIndex: number | undefined;
	queue: ReadonlyArray<QueuedTrack>;
}

const renderRow = template(
	/* HTML */ `
		<li class="pzm-tray-track">
			<button class="pzm-tray-handle" type="button"></button
			><button class="pzm-tray-pick" type="button">
				<span class="pzm-tray-title"><span class="pzm-tray-name"></span></span
				><span class="pzm-tray-artist"></span></button
			><sonic-button class="pzm-button-small"></sonic-button>
		</li>
	`,
	HTMLLIElement,
);

const rowAttributes = { isCurrent: 'data-current' } as const satisfies Partial<
	Record<keyof RowEntry, `data-${string}`>
>;

const rowControls = new WeakMap<Element, Omit<RowPress, 'button'>>();

export function rowPressAt(target: EventTarget | null): RowPress | undefined {
	if (!(target instanceof Element)) return undefined;

	const button = target.closest('button');
	const control = button ? rowControls.get(button.closest('sonic-button') ?? button) : undefined;
	if (!button || !control) return undefined;

	return { ...control, button };
}

export function trayRows(
	list: HTMLElement,
	{
		icons,
		labels,
		openTrackMenu,
		renderTrackMetadata,
	}: Pick<PlayerContext, 'icons' | 'labels' | 'openTrackMenu' | 'renderTrackMetadata'>,
	signal: AbortSignal,
): (view: TrayListView) => void {
	const isMenuShown = openTrackMenu !== undefined;
	const reconcile = keyedChildren<RowEntry, TrayChild>(list, {
		create: (entry) => {
			const child = createRow(entry.track.queueId, {
				icons,
				isMenuShown,
				labels,
				renderTrackMetadata,
			});

			signal.addEventListener(
				'abort',
				() => {
					child.lifetime.abort();
				},
				{ once: true, signal: child.lifetime.signal },
			);

			return child;
		},
		key: (entry) => entry.track.queueId,
		remove: (child) => {
			child.lifetime.abort();
		},
		update: (child, entry) => {
			child.update(entry);
		},
	});

	return (view) => {
		reconcile(trayEntries(view));
	};
}

function createRow(
	queueId: string,
	{ icons, isMenuShown, labels, renderTrackMetadata }: RowRender,
): TrayChild {
	const node = renderRow();
	const [handle, pick] = requireChildren(node, 'button', 2, HTMLButtonElement);
	const remove = requireChild(node, 'sonic-button', HTMLElement);
	const name = requireChild(node, '.pzm-tray-name', HTMLElement);
	const artist = requireChild(node, '.pzm-tray-artist', HTMLElement);
	const menu = isMenuShown ? renderMenuButton(icons) : undefined;
	const lifetime = new AbortController();
	const { signal } = lifetime;
	// `trayEntries` builds every entry afresh, so a row compares the fields it last applied
	let applied: RowEntry | undefined;

	node.dataset.queueId = queueId;
	name.after(clonePlayingIcon(icons));
	handle.setAttribute('aria-label', labels.reorder);
	handle.append(cloneIcon(icons, 'dragHandle'));
	remove.setAttribute('aria-label', labels.removeFromQueue);
	remove.append(cloneIcon(icons, 'close'));
	rowControls.set(handle, { control: 'handle', queueId, signal });
	rowControls.set(pick, { control: 'pick', queueId, signal });
	rowControls.set(remove, { control: 'remove', queueId, signal });
	if (menu) {
		remove.before(menu);
		rowControls.set(menu, { control: 'menu', queueId, signal });
	}

	return {
		lifetime,
		node,
		update: (entry) => {
			const previous = applied;
			if (previous && isSameRow(previous, entry)) return;

			applied = entry;
			node.toggleAttribute(rowAttributes.isCurrent, entry.isCurrent);
			handle.disabled = !entry.isMovable;
			if (entry.track === previous?.track) return;

			writeText(name, entry.track.title);
			writeText(artist, entry.track.artistLine);
			if (menu) writeLabel(menu, formatTemplate(labels.trackMenu, { title: entry.track.title }));
			if (renderTrackMetadata) writeMetadataCell(pick, renderTrackMetadata(entry.track));
		},
	};
}

function isSameRow(previous: RowEntry, entry: RowEntry): boolean {
	return (
		previous.track === entry.track &&
		previous.isCurrent === entry.isCurrent &&
		previous.isMovable === entry.isMovable
	);
}

function renderMenuButton(icons: PlayerIcons): HTMLElement {
	return renderSonicButton({ className: 'pzm-button-small', icons: [cloneIcon(icons, 'more')] });
}

function trayEntries({ currentIndex, queue }: TrayListView): Array<RowEntry> {
	return queue.map((track, index) => ({
		isCurrent: index === currentIndex,
		isMovable: queue.length > 1,
		track,
	}));
}
