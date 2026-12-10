import type { LayoutPass } from '#lib/layout-batch.ts';

import { readPxProperty } from '#element/read-px-property.ts';

interface MarkerLook {
	dimmed?: boolean;
	end?: number;
	kind?: string;
}

export interface Point {
	x: number;
	y: number;
}

interface MarkerBand<Marker extends MarkerLook> {
	inReach: (point: Point, widthPx: number) => Array<number>;
	layout: (
		markers: ReadonlyArray<Marker>,
		proportions: ReadonlyArray<[number, number]>,
		draw?: (marker: Marker, part: HTMLElement) => void,
	) => LayoutPass;
	part: (markers: ReadonlyArray<Marker>, index: number) => HTMLElement | undefined;
}

// Interpolated into a style, so anything else falls back to the default colour
const kindPattern = /^[a-z][a-z0-9-]*$/;

const snapMarginPx = 4;

export function isKind(kind: string | undefined): kind is string {
	return kind !== undefined && kindPattern.test(kind);
}

export function writeKind(part: HTMLElement, kind: string | undefined, fallback: string): void {
	if (!isKind(kind)) {
		part.style.removeProperty('--_pzm-marker');
		return;
	}

	part.style.setProperty('--_pzm-marker', `var(--pzm-marker-${kind}, var(${fallback}))`);
}

function createPart(marker: MarkerLook): HTMLElement {
	const part = document.createElement('div');

	part.className = marker.end === undefined ? 'pzm-wavestrip-marker' : 'pzm-wavestrip-region';
	writeKind(part, marker.kind, '--_pzm-marker-default');
	if (marker.dimmed === true) part.dataset.pzmDimmed = '';

	return part;
}

export function createMarkerBand<Marker extends MarkerLook>(band: HTMLElement): MarkerBand<Marker> {
	type Draw = (marker: Marker, part: HTMLElement) => void;

	interface Placement {
		markers: ReadonlyArray<Marker>;
		parts: ReadonlyArray<HTMLElement>;
		proportions: ReadonlyArray<[number, number]>;
	}

	let built:
		| undefined
		| { draw: Draw | undefined; markers: ReadonlyArray<Marker>; parts: Array<HTMLElement> };
	let placed: Array<{ at: number; index: number; lane: number }> = [];

	const px = (property: string): number => readPxProperty(getComputedStyle(band), property, 0);

	function build(markers: ReadonlyArray<Marker>, draw: Draw | undefined): Array<HTMLElement> {
		const parts = markers.map((marker) => {
			const part = createPart(marker);

			if (draw && marker.end === undefined) {
				part.style.setProperty('--_pzm-marker-paint', 'transparent');
				draw(marker, part);
			}

			return part;
		});

		band.replaceChildren(...parts);
		built = { draw, markers, parts };

		return parts;
	}

	function place(
		{ markers, parts, proportions }: Placement,
		[widthPx, stepPx]: [number, number],
	): void {
		const points = markers.flatMap((marker, index) =>
			marker.end === undefined ? [{ at: proportions[index]?.[0] ?? 0, index }] : [],
		);
		const lanes = markerLanes(
			points.map(({ at }) => at * widthPx),
			stepPx,
		);

		placed = points.map((point, order) => ({ ...point, lane: lanes[order] ?? 0 }));
		for (const [index, part] of parts.entries()) {
			const [from, to] = proportions[index] ?? [0, 0];

			part.style.setProperty('--_pzm-marker-from', String(from));
			part.style.setProperty('--_pzm-marker-to', String(to));
		}
		for (const { index, lane } of placed) {
			parts[index]?.style.setProperty('--_pzm-marker-lane', String(lane));
		}
	}

	return {
		inReach: (point, widthPx) => {
			const size = px('--_pzm-marker-size');
			const step = px('--_pzm-marker-step');

			return centersInReach(
				point,
				placed.map(({ at, lane }) => ({ x: at * widthPx, y: size / 2 + lane * step })),
				size / 2 + snapMarginPx,
			).flatMap((order) => placed[order]?.index ?? []);
		},
		layout: (markers, proportions, draw) => {
			let parts: Array<HTMLElement> = [];

			return {
				measure: () => {
					const widthPx = band.getBoundingClientRect().width;
					const stepPx = px('--_pzm-marker-step');

					return () => {
						place({ markers, parts, proportions }, [widthPx, stepPx]);
					};
				},
				prepare: () => {
					// A `markers` write always makes a new array, so the same array and renderer mean no write
					parts =
						built?.markers === markers && built.draw === draw ? built.parts : build(markers, draw);
				},
			};
		},
		part: (markers, index) => (built?.markers === markers ? built.parts[index] : undefined),
	};
}

export function markerLanes(positions: ReadonlyArray<number>, minDistance: number): Array<number> {
	const lastInLane: Array<number> = [];

	return positions.map((position) => {
		const free = lastInLane.findIndex((last) => position - last >= minDistance);
		const lane = free === -1 ? lastInLane.length : free;

		lastInLane[lane] = position;

		return lane;
	});
}

// A later marker wins a tie, as it is drawn over the earlier one
export function centersInReach(
	point: Point,
	centers: ReadonlyArray<Point>,
	reach: number,
): Array<number> {
	return centers
		.map((center, index) => ({
			distance: (center.x - point.x) ** 2 + (center.y - point.y) ** 2,
			index,
		}))
		.filter(({ distance }) => distance <= reach * reach)
		.toSorted((first, second) => first.distance - second.distance || second.index - first.index)
		.map(({ index }) => index);
}
