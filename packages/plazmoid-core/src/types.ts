import type { WavedataDescriptor } from '@xsynaptic/plazmoid-wavedata';

// Reported beside the statuses, never in place of one
export type EngineDiagnostic = MediaSnapshot &
	(
		| {
				// From when the ended track should have finished, by the clock at its last `timeupdate`
				gapMs: number;
				isHiddenAtEnd: boolean;
				isHiddenAtPlaying: boolean;
				kind: 'crossing';
				state: CrossingState;
		  }
		| { bufferedAheadSeconds: number; hasPlayed: boolean; kind: 'stall' }
		| { code?: number; kind: 'media-error'; message: string }
		| { isActivationLive?: boolean; kind: 'play-rejected'; message: string; name: string }
		| { kind: 'retry-recovered'; stage: PlaybackErrorStage }
	);

export type CrossingState = 'buffering' | 'cold' | 'ready' | 'refused';

export type PlaybackDiagnostic = EngineDiagnostic & { isRetry: boolean; trackId: string };

export interface PlaybackError {
	stage: PlaybackErrorStage;
	trackId: string;
}

export type PlaybackErrorStage = 'decode' | 'network' | 'resolve' | 'unsupported';

// `capped` and `unplayable` are terminal like `error`: the resolver declined, or a load failed on a type the browser's probe had rejected
export type PlayerStatus =
	'capped' | 'error' | 'idle' | 'loading' | 'paused' | 'playing' | 'unplayable';

// Each resolver is handed the track as the host queued it, its own extra fields included, even after a reload
export interface PlayerUrls {
	// `undefined` settles on a plain groove and the panel's grid; a rejection draws the same and is asked again
	detail?: ((track: Track) => Promise<TrackDetail | undefined>) | undefined;
	// For a URL worked out per play; absent plays the track's own `sources`
	stream?: (track: Track) => Promise<StreamResolution>;
	// Rows the page payload lacks; an id left out of the answer is dropped
	tracks?: (trackIds: ReadonlyArray<string>) => Promise<ReadonlyArray<Track>>;
}

// One square rendition; `width` is its size in pixels
export interface TrackArtwork {
	src: string;
	type?: string;
	width: number;
}

// One timestamped section of a track; its artist line arrives resolved, since the player holds no catalogue
export interface CuePoint {
	// Empty where the track carries no credit
	artistLine: string;
	metadata?: CueMetadata;
	startSeconds: number;
	title: string;
}

export type CueMetadata = RegisteredMetadata<'cueMetadata'>;

// JSON because the queue and details persist
export interface JsonRecord {
	readonly [key: string]: JsonValue;
}

export type JsonValue = boolean | JsonRecord | null | number | ReadonlyArray<JsonValue> | string;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty until a site's augmentation fills it
export interface PlazmoidRegister {}

// The store stamps an id as tracks are enqueued, so a row keeps its node across a reorder
export interface QueuedTrack extends Track {
	queueId: string;
}

export interface Track {
	artistLine: string;
	// Ascending by width
	artwork?: ReadonlyArray<TrackArtwork>;
	durationMs?: number;
	metadata?: TrackMetadata;
	// Absent renders the title as plain text
	releaseHref?: string;
	releaseTitle: string;
	// In order of preference
	sources?: ReadonlyArray<StreamSource>;
	title: string;
	trackId: string;
}

export type TrackMetadata = RegisteredMetadata<'trackMetadata'>;

export interface TrackDetail {
	// Timestamped tracks, in order
	cuePoints?: ReadonlyArray<CuePoint>;
	// Every section the track has, so cue points covering part of it can say where they run out
	trackCount?: number;
	waveform?: WavedataDescriptor;
}

export type StreamResolution =
	{ sources: ReadonlyArray<StreamSource>; status: 'ok' } | { status: 'capped' };

// `type` is a MIME type with codecs, probed before loading; absent skips the probe
export interface StreamSource {
	type?: string;
	url: string;
}

interface MediaSnapshot {
	networkState: number;
	positionSeconds: number;
	readyState: number;
}

// Distributes over a union, so one member that is not JSON rejects the whole type
type IsJsonRecord<Metadata> =
	Metadata extends ReadonlyArray<unknown>
		? false
		: Metadata extends JsonFields<Metadata> & object
			? true
			: false;

// Keyed by the type's own fields, so an interface passes without the index signature `JsonRecord` has
// `undefined` too, since storage drops it as the runtime check does
type JsonFields<Metadata> = { readonly [Field in keyof Metadata]?: JsonValue | undefined };

// No value fits it, and its one key names the problem in the error a site sees
interface NotJsonRecord {
	readonly 'Registered PlazmoidRegister metadata must be a JSON record': never;
}

type RegisteredMetadata<Key extends string> =
	PlazmoidRegister extends Record<Key, infer Metadata>
		? false extends IsJsonRecord<Metadata>
			? NotJsonRecord
			: Metadata
		: JsonRecord;
