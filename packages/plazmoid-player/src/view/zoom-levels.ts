// Below about 45 the envelope reads as a band rather than as beats; the two lowest rungs buy context at that cost
export const panelZoomLevels: ReadonlyArray<number> = [20, 30, 45, 70, 105, 160, 240];

export const panelZoomDefault = 70;
const panelZoomMin = Math.min(...panelZoomLevels);
const panelZoomMax = Math.max(...panelZoomLevels);

export function isPanelZoom(pxPerSecond: number): boolean {
	return pxPerSecond >= panelZoomMin && pxPerSecond <= panelZoomMax;
}
