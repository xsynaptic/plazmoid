import type { RegionLink } from '#elements/region.ts';
import type { KeyScrub } from '#lib/key-scrub.ts';
import type { PressArbiter, PressOwner } from '#lib/press-arbiter.ts';
import type { RegionDragState, RegionSpan } from '#lib/region-drag.ts';
import type { ValueMapping } from '#lib/value-mapping.ts';

import { readPxProperty } from '#element/read-px-property.ts';
import { placeChildren, template } from '#element/render.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { linkRegion, ownRegions, PzmRegion } from '#elements/region.ts';
import { writeSliderAria } from '#elements/value-axis.ts';
import { dragThresholdPx } from '#lib/drag-step.ts';
import { focusByPointer } from '#lib/focus-by-pointer.ts';
import { createKeyScrub } from '#lib/key-scrub.ts';
import { writeKind } from '#lib/marker-band.ts';
import {
	moveRegionTo,
	regionAt,
	regionTravel,
	startRegionDrag,
	stepRegionDrag,
} from '#lib/region-drag.ts';

interface LayerHost {
	element: HTMLElement;
	isDisabled: () => boolean;
	keyTarget: (key: string, from: number) => number | undefined;
	layer: HTMLElement;
	mapping: () => ValueMapping;
	outside: () => ((event: PointerEvent) => boolean) | undefined;
	pressAt: (event: PointerEvent) => {
		marker: number | undefined;
		travel: { startPx: number; travelPx: number };
	};
	presses: () => PressArbiter | undefined;
	seek: (event: PointerEvent) => void;
	speak: (span: RegionSpan) => string;
}

interface Drawn {
	kind: string | undefined;
	link: RegionLink;
	part: HTMLElement;
	region: PzmRegion;
}

interface RegionPress {
	drawn: Drawn;
	from: RegionSpan;
	outside: ((event: PointerEvent) => boolean) | undefined;
	press: PointerEvent;
	state: RegionDragState;
}

const renderPart = template(
	/* HTML */ `
		<div class="pzm-region" role="slider">
			<div class="pzm-region-bracket"></div>
		</div>
	`,
	HTMLDivElement,
);

function hasMoved(from: RegionSpan, to: RegionSpan): boolean {
	return from.start !== to.start || from.end !== to.end;
}

function clippedEnds(region: PzmRegion, [low, high]: [number, number]): string | undefined {
	const ends = [
		...(Math.min(region.start, region.end) < low ? ['start'] : []),
		...(Math.max(region.start, region.end) > high ? ['end'] : []),
	];

	return ends.length > 0 ? ends.join(' ') : undefined;
}

function writeProperty(part: HTMLElement, name: string, value: string): void {
	if (part.style.getPropertyValue(name) !== value) part.style.setProperty(name, value);
}

export class RegionLayer {
	readonly owner: PressOwner<RegionPress> = {
		cancel: ({ drawn, from }) => {
			drawn.link.input(from);
		},
		grab: (event) => this.#grab(event),
		lift: ({ press, state }) => {
			if (!state.isEngaged) this.#host.seek(press);
		},
		move: (press, event) => {
			this.#dragTo(press, event);
		},
		release: ({ drawn, from }) => {
			this.#letGo(drawn, from);
		},
		secondPress: 'abandon',
	};

	#drawn: Array<Drawn> = [];

	readonly #host: LayerHost;

	#key: string | undefined;

	readonly #keyScrub: KeyScrub<Drawn, RegionSpan>;

	constructor(host: LayerHost, signal: AbortSignal) {
		const observer = new MutationObserver(() => {
			this.render();
		});

		this.#host = host;
		this.#keyScrub = createKeyScrub(({ from, source }) => {
			this.#letGo(source, from);
		}, signal);
		this.#bindKeys(signal);
		observer.observe(host.element, { childList: true });
		ownRegions(
			host.element,
			(region) => {
				this.#redraw(region);
			},
			signal,
		);
		signal.addEventListener(
			'abort',
			() => {
				observer.disconnect();
			},
			{ once: true },
		);
		this.render();
	}

	follow(): void {
		if (this.#drawn.length === 0) return;
		if (this.#stripKey() !== this.#key) this.render();
	}

	render(): void {
		const host = this.#host;
		const regions = [...host.element.children].filter((child) => child instanceof PzmRegion);
		const drawn = regions.map((region) => this.#draw(region));

		this.#drawn = drawn;
		this.#key = this.#stripKey();
		placeChildren(
			host.layer,
			drawn.map(({ part }) => part),
		);
		this.#dropGone();
	}

	#bindKeys(signal: AbortSignal): void {
		const { layer } = this.#host;

		layer.addEventListener(
			'keydown',
			(event) => {
				const entry = this.#drawn.find(({ part }) => part === event.target);
				if (!entry || event.defaultPrevented || this.#pressed()) return;

				if (this.#isEnabled(entry)) this.#keyTo(entry, event);
			},
			{ signal },
		);
		layer.addEventListener(
			'keyup',
			(event) => {
				this.#keyScrub.lift(event);
			},
			{ signal },
		);
		// No event fires when a label arrives, so focus picks it up
		layer.addEventListener(
			'focusin',
			() => {
				this.render();
			},
			{ signal },
		);
		layer.addEventListener('focusout', this.#keyScrub.end, { signal });
	}

	#dragTo(press: RegionPress, event: PointerEvent): void {
		const { drawn, from, outside } = press;
		const wasEngaged = press.state.isEngaged;
		const { span, state } = stepRegionDrag(this.#host.mapping(), press.state, {
			isFine: event.shiftKey,
			position: event.clientX,
		});

		press.state = state;
		if (!span) return;

		if (!wasEngaged) focusByPointer(drawn.part);
		drawn.link.input(outside?.(event) === true ? from : span);
	}

	#draw(region: PzmRegion): Drawn {
		const host = this.#host;
		const known = this.#drawn.find((entry) => entry.region === region);
		const entry = known ?? {
			kind: undefined,
			link: linkRegion(region),
			part: renderPart(),
			region,
		};
		const { link, part } = entry;
		const mapping = host.mapping();
		const span = link.span();

		writeProperty(part, '--_pzm-region-from', String(mapping.proportionOf(span.start)));
		writeProperty(part, '--_pzm-region-to', String(mapping.proportionOf(span.end)));
		if (!known || entry.kind !== region.kind) {
			entry.kind = region.kind;
			writeKind(part, region.kind, '--_pzm-ink');
		}
		writeAttribute(part, 'data-pzm-clipped', clippedEnds(region, mapping.bounds));
		writeSliderAria(part, {
			bounds: regionTravel(span, mapping.bounds),
			isDisabled: !this.#isEnabled(entry),
			orientation: 'horizontal',
			spoken: { now: span.start, text: host.speak(span) },
			tabStop: region.getAttribute('tabindex') === '-1' ? '-1' : '0',
		});
		link.draw(part);

		return entry;
	}

	#dropGone(): void {
		const isGone = (entry: Drawn): boolean =>
			!this.#drawn.includes(entry) || !this.#isEnabled(entry);
		const press = this.#pressed();
		const scrub = this.#keyScrub.current();

		if (press && isGone(press.drawn)) this.#host.presses()?.end();
		if (scrub && isGone(scrub.source)) this.#keyScrub.end();
	}

	#grab(event: PointerEvent): RegionPress | undefined {
		const [first] = this.#drawn;
		if (!first) return undefined;

		const host = this.#host;
		const {
			marker,
			travel: { startPx, travelPx },
		} = host.pressAt(event);
		if (marker !== undefined) return undefined;

		const mapping = host.mapping();
		// A short region is drawn at least its two bracket sides wide, and takes a press across them
		const leastPx =
			2 * readPxProperty(getComputedStyle(first.part), '--_pzm-region-bracket-width', 0);
		const index = regionAt(
			this.#drawn.map((entry) => {
				if (!this.#isEnabled(entry)) return;

				const { end, start } = entry.link.span();
				const fromPx = mapping.proportionOf(start) * travelPx;

				return [fromPx, Math.max(mapping.proportionOf(end) * travelPx, fromPx + leastPx)];
			}),
			event.clientX - startPx,
		);
		const drawn = index === undefined ? undefined : this.#drawn[index];
		if (!drawn) return undefined;

		this.#keyScrub.end();

		const from = drawn.link.span();

		drawn.link.hold('pointer');

		return {
			drawn,
			from,
			outside: host.outside(),
			press: event,
			state: startRegionDrag({
				from,
				position: event.clientX,
				thresholdPx: dragThresholdPx(event.pointerType),
				widthPx: travelPx,
			}),
		};
	}

	#isEnabled({ link }: Drawn): boolean {
		return !this.#host.isDisabled() && !link.isDisabled();
	}

	#keyTo(entry: Drawn, event: KeyboardEvent): void {
		const from = entry.link.span();
		const start = this.#host.keyTarget(event.key, from.start);
		if (start === undefined) return;

		event.preventDefault();

		const next = moveRegionTo(this.#host.mapping(), from, start);

		if (!event.repeat) {
			this.#keyScrub.end();
			if (entry.link.input(next)) entry.link.change();
			return;
		}

		this.#keyScrub.repeat(event, entry, from);
		entry.link.hold('keys');
		entry.link.input(next);
	}

	#letGo({ link }: Drawn, from: RegionSpan): void {
		link.hold(undefined);
		if (hasMoved(from, link.span())) link.change();
	}

	#pressed(): RegionPress | undefined {
		return this.#host.presses()?.current(this.owner);
	}

	#redraw(region: PzmRegion): void {
		if (this.#drawn.every((entry) => entry.region !== region)) {
			this.render();
			return;
		}

		this.#draw(region);
		this.#dropGone();
	}

	// A changed value formatter is told by what it says of one time
	#stripKey(): string {
		const host = this.#host;
		const mapping = host.mapping();
		const [low, high] = mapping.bounds;

		return [
			low,
			high,
			mapping.proportionOf((low + high) / 2),
			host.isDisabled(),
			host.speak({ end: high, start: high }),
		].join('|');
	}
}
