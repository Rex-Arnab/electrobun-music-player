import type { RPCSchema } from "electrobun/bun";

export type Track = {
	id: number;
	path: string;
	title: string;
	artist: string;
	album: string;
	genre: string;
	year: number;
	duration: number;
	format: string;
	has_art: boolean;
	folder_id: number;
};

export type Folder = {
	id: number;
	path: string;
	added_at: string;
	last_scanned_at: string;
	track_count: number;
};

export type QueueItem = {
	id: number;
	track_id: number;
	position: number;
};

export type Preferences = {
	volume: number;
	repeat_mode: "none" | "one" | "all";
	shuffle: boolean;
	last_track_id: number | null;
};

export type ScanProgress = {
	folder: string;
	current: number;
	total: number;
	file: string;
};

export type MusicPlayerRPC = {
	bun: RPCSchema<{
		requests: {
			scanFolder: {
				params: { path: string };
				response: { folder_id: number; track_count: number };
			};
			pickAndScanFolder: {
				params: {};
				response: { folder_id: number; track_count: number } | null;
			};
			getFolders: {
				params: {};
				response: Folder[];
			};
			removeFolder: {
				params: { id: number };
				response: boolean;
			};
			getTracks: {
				params: { folder_id?: number };
				response: Track[];
			};
			getTrackArt: {
				params: { id: number };
				response: string | null;
			};
			searchTracks: {
				params: { query: string };
				response: Track[];
			};
			getQueue: {
				params: {};
				response: QueueItem[];
			};
			saveQueue: {
				params: { track_ids: number[] };
				response: boolean;
			};
			getPreferences: {
				params: {};
				response: Preferences;
			};
			savePreferences: {
				params: Partial<Preferences>;
				response: boolean;
			};
			getAudioPort: {
				params: {};
				response: number;
			};
			showTrackContextMenu: {
				params: { track_id: number };
				response: boolean;
			};
			setMiniPlayer: {
				params: { enabled: boolean };
				response: boolean;
			};
		};
		messages: {};
	}>;
	webview: RPCSchema<{
		requests: {};
		messages: {
			scanProgress: ScanProgress;
			scanComplete: { folder_id: number; track_count: number };
			menuAction: { action: string };
		};
	}>;
};
