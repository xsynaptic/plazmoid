// An interface, as a site would write it, to prove one passes the JSON check
interface TrackMetadataFields {
	bpm?: string;
	// Proves an explicit `undefined` passes the JSON check
	note?: string | undefined;
	tags?: ReadonlyArray<string>;
}

declare module '@xsynaptic/plazmoid-core' {
	interface PlazmoidRegister {
		cueMetadata: { bpm?: string };
		trackMetadata: TrackMetadataFields;
	}
}

export {};
