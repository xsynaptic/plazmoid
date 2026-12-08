import type { StoreApi } from 'zustand/vanilla';

import type { CreateAudioEngine } from '#engine/audio-engine.ts';
import type { PlayerStorage } from '#lib/storage.ts';
import type {
	CueMetadata,
	PlaybackDiagnostic,
	PlaybackError,
	PlayerStatus,
	PlayerUrls,
	PlazmoidRegister,
	QueuedTrack,
	Track,
	TrackDetail,
	TrackMetadata,
} from '#types.ts';

// Property syntax so an element can select one action without tripping `unbound-method`
export interface PlayerActions {
	clearQueue: () => void;
	// A field left out keeps its value, and an unchanged config writes nothing
	configure: (config: { seekSeconds?: number | undefined; urls?: PlayerUrls | undefined }) => void;
	// The element's own clock, far finer than the `timeupdate` behind `currentTimeSeconds`; read inside a rAF loop rather than subscribed to
	getCurrentTime: () => number | undefined;
	// A crossing hands over to the other element, so observe it through `observeMediaElement`
	getMediaElement: () => HTMLMediaElement | undefined;
	hasPlayed: (queueId: string) => boolean;
	// Replaces the queue and unloads whatever played; nothing plays until a gesture asks
	loadQueue: (tracks: ReadonlyArray<Track>) => void;
	// A shuffled play order moves with the track rather than reshuffling
	moveTrack: (from: number, to: number) => void;
	next: () => void;
	pause: () => void;
	// Never pauses, for a remote that sends play and pause as separate actions
	play: () => void;
	playAt: (index: number) => void;
	playQueue: (tracks: ReadonlyArray<Track>, startTrackId?: string) => void;
	// Jumps to the track when its id is queued, and otherwise appends it and jumps
	playTrack: (track: Track) => void;
	previous: () => void;
	queueTracks: (tracks: ReadonlyArray<Track>) => void;
	// Swaps in the fresh copy of every queued track it is handed, so a queue restored from an older build picks up new fields
	refreshQueue: (tracks: ReadonlyArray<Track>) => void;
	removeAt: (index: number) => void;
	seek: (seconds: number) => void;
	// Clamped into the loaded track, so the seek buttons and the lock screen cannot run past either end
	seekBy: (deltaSeconds: number) => void;
	// By `queueId`, so duplicates stay distinct; anything but the queue's own ids reordered changes nothing
	setQueueOrder: (queueIds: ReadonlyArray<string>) => void;
	// Clamped into 0..1; a level above zero ends a mute
	setVolume: (volume: number) => void;
	// Unmuting a level of zero lands at a quarter, so the press is never answered with silence
	toggleMuted: () => void;
	togglePaused: () => void;
	toggleShuffle: () => void;
}

export interface PlayerState {
	// Index into `queue`, not `playOrder`
	currentIndex: number | undefined;
	currentTimeSeconds: number;
	// By `trackId`, for queued tracks only; an entry means the host has answered, so an absent one is still on its way
	details: ReadonlyMap<string, TrackDetail>;
	// A fresh object per report, so its identity marks each one; never persisted
	diagnostic: PlaybackDiagnostic | undefined;
	durationSeconds: number | undefined;
	// Beside `volume` rather than a volume of zero, so an unmute after a reload returns to the level
	isMuted: boolean;
	// Intent, as `HTMLMediaElement.paused` is: false from the press, before any sound
	isPaused: boolean;
	isShuffling: boolean;
	// The last terminal failure, cleared as a new load starts
	playbackError: PlaybackError | undefined;
	// A permutation of queue indices
	playOrder: Array<number>;
	// The next track, once it is preloading ahead of the end
	preparedQueueId: string | undefined;
	queue: Array<QueuedTrack>;
	// Read once, as the bar and the overlay connect
	seekSeconds: number;
	status: PlayerStatus;
	// `undefined` renders the player inert
	urls: PlayerUrls | undefined;
	volume: number;
}

export type PlayerStore = PlayerActions & PlayerState;

export type PlayerStoreApi = Omit<StoreApi<PlayerStore>, 'setState'>;

type MetadataParsers = CueMetadataParser & TrackMetadataParser;

type CueMetadataParser =
	PlazmoidRegister extends Record<'cueMetadata', unknown>
		? { parseCueMetadata: MetadataParser<CueMetadata> }
		: { parseCueMetadata?: never };

type TrackMetadataParser =
	PlazmoidRegister extends Record<'trackMetadata', unknown>
		? { parseTrackMetadata: MetadataParser<TrackMetadata> }
		: { parseTrackMetadata?: never };

// `undefined` refuses the value
type MetadataParser<Metadata> = (value: unknown) => Metadata | undefined;

export interface InitialPreferences {
	isMuted?: boolean | undefined;
	volume?: number | undefined;
}

export type PlayerStoreOptions = InitialPreferences &
	MetadataParsers & {
		createEngine?: CreateAudioEngine | undefined;
		storage?: PlayerStorage | undefined;
	};

export type PlayerStoreArguments = object extends MetadataParsers
	? [options?: PlayerStoreOptions]
	: [options: PlayerStoreOptions];

// Every parser optional, so a test builds a store with or without one whatever is registered
export interface WritablePlayerStoreOptions extends InitialPreferences {
	createEngine?: CreateAudioEngine | undefined;
	parseCueMetadata?: MetadataParser<CueMetadata> | undefined;
	parseTrackMetadata?: MetadataParser<TrackMetadata> | undefined;
	storage?: PlayerStorage | undefined;
}
