import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { Utils } from "electrobun/bun";
import type { Track, Folder, QueueItem, Preferences } from "./rpc";

const userDataDir = Utils.paths.userData;
mkdirSync(userDataDir, { recursive: true });

const dbPath = `${userDataDir}/music-player.db`;
const db = new Database(dbPath, { create: true });

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
	CREATE TABLE IF NOT EXISTS folders (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		path TEXT UNIQUE NOT NULL,
		added_at TEXT NOT NULL DEFAULT (datetime('now')),
		last_scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
`);

db.exec(`
	CREATE TABLE IF NOT EXISTS tracks (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		path TEXT UNIQUE NOT NULL,
		title TEXT NOT NULL DEFAULT '',
		artist TEXT NOT NULL DEFAULT '',
		album TEXT NOT NULL DEFAULT '',
		genre TEXT NOT NULL DEFAULT '',
		year INTEGER NOT NULL DEFAULT 0,
		duration REAL NOT NULL DEFAULT 0,
		format TEXT NOT NULL DEFAULT '',
		has_art INTEGER NOT NULL DEFAULT 0,
		art_base64 TEXT,
		folder_id INTEGER NOT NULL,
		FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
	);
`);

db.exec(`
	CREATE TABLE IF NOT EXISTS queue (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		track_id INTEGER NOT NULL,
		position INTEGER NOT NULL,
		FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
	);
`);

db.exec(`
	CREATE TABLE IF NOT EXISTS preferences (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);
`);

// Prepared statements
const stmts = {
	insertFolder: db.prepare("INSERT OR IGNORE INTO folders (path) VALUES (?) RETURNING id"),
	updateFolderScan: db.prepare("UPDATE folders SET last_scanned_at = datetime('now') WHERE id = ?"),
	getAllFolders: db.prepare(`
		SELECT f.*, (SELECT COUNT(*) FROM tracks t WHERE t.folder_id = f.id) as track_count
		FROM folders f ORDER BY f.added_at DESC
	`),
	deleteFolder: db.prepare("DELETE FROM folders WHERE id = ?"),
	getFolderByPath: db.prepare("SELECT * FROM folders WHERE path = ?"),

	insertTrack: db.prepare(`
		INSERT OR REPLACE INTO tracks (path, title, artist, album, genre, year, duration, format, has_art, art_base64, folder_id)
		VALUES ($path, $title, $artist, $album, $genre, $year, $duration, $format, $has_art, $art_base64, $folder_id)
	`),
	getAllTracks: db.prepare(
		"SELECT id, path, title, artist, album, genre, year, duration, format, has_art, folder_id FROM tracks ORDER BY artist, album, title"
	),
	getTracksByFolder: db.prepare(
		"SELECT id, path, title, artist, album, genre, year, duration, format, has_art, folder_id FROM tracks WHERE folder_id = ? ORDER BY artist, album, title"
	),
	getTrackArt: db.prepare("SELECT art_base64 FROM tracks WHERE id = ?"),
	getTrackById: db.prepare("SELECT id, path, title, artist, album, genre, year, duration, format, has_art, folder_id FROM tracks WHERE id = ?"),
	searchTracks: db.prepare(`
		SELECT id, path, title, artist, album, genre, year, duration, format, has_art, folder_id FROM tracks
		WHERE title LIKE $q OR artist LIKE $q OR album LIKE $q
		ORDER BY artist, album, title LIMIT 100
	`),
	deleteTracksByFolder: db.prepare("DELETE FROM tracks WHERE folder_id = ?"),

	clearQueue: db.prepare("DELETE FROM queue"),
	insertQueueItem: db.prepare("INSERT INTO queue (track_id, position) VALUES (?, ?)"),
	getQueue: db.prepare("SELECT * FROM queue ORDER BY position ASC"),

	getPref: db.prepare("SELECT value FROM preferences WHERE key = ?"),
	setPref: db.prepare("INSERT OR REPLACE INTO preferences (key, value) VALUES (?, ?)"),
};

export function addFolder(path: string): number | null {
	const row = stmts.insertFolder.get(path) as { id: number } | null;
	if (row) return row.id;
	const existing = stmts.getFolderByPath.get(path) as { id: number } | null;
	return existing?.id ?? null;
}

export function updateFolderScanTime(id: number) {
	stmts.updateFolderScan.run(id);
}

export function getAllFolders(): Folder[] {
	return stmts.getAllFolders.all() as Folder[];
}

export function deleteFolder(id: number): boolean {
	stmts.deleteTracksByFolder.run(id);
	const result = stmts.deleteFolder.run(id);
	return result.changes > 0;
}

export function insertTrack(track: {
	path: string;
	title: string;
	artist: string;
	album: string;
	genre: string;
	year: number;
	duration: number;
	format: string;
	has_art: boolean;
	art_base64: string | null;
	folder_id: number;
}) {
	stmts.insertTrack.run({
		$path: track.path,
		$title: track.title,
		$artist: track.artist,
		$album: track.album,
		$genre: track.genre,
		$year: track.year,
		$duration: track.duration,
		$format: track.format,
		$has_art: track.has_art ? 1 : 0,
		$art_base64: track.art_base64,
		$folder_id: track.folder_id,
	});
}

export function getAllTracks(folder_id?: number): Track[] {
	if (folder_id !== undefined) {
		return stmts.getTracksByFolder.all(folder_id) as Track[];
	}
	return stmts.getAllTracks.all() as Track[];
}

export function getTrackArt(id: number): string | null {
	const row = stmts.getTrackArt.get(id) as { art_base64: string | null } | null;
	return row?.art_base64 ?? null;
}

export function getTrackById(id: number): Track | null {
	return (stmts.getTrackById.get(id) as Track) ?? null;
}

export function searchTracks(query: string): Track[] {
	const q = `%${query}%`;
	return stmts.searchTracks.all({ $q: q }) as Track[];
}

export function saveQueue(trackIds: number[]) {
	stmts.clearQueue.run();
	for (let i = 0; i < trackIds.length; i++) {
		stmts.insertQueueItem.run(trackIds[i], i);
	}
}

export function getQueue(): QueueItem[] {
	return stmts.getQueue.all() as QueueItem[];
}

export function getPreferences(): Preferences {
	const get = (key: string, fallback: string): string => {
		const row = stmts.getPref.get(key) as { value: string } | null;
		return row?.value ?? fallback;
	};
	return {
		volume: parseFloat(get("volume", "0.8")),
		repeat_mode: get("repeat_mode", "none") as Preferences["repeat_mode"],
		shuffle: get("shuffle", "false") === "true",
		last_track_id: (() => {
			const v = get("last_track_id", "");
			return v ? parseInt(v, 10) : null;
		})(),
	};
}

export function savePreferences(prefs: Partial<Preferences>) {
	if (prefs.volume !== undefined) stmts.setPref.run("volume", String(prefs.volume));
	if (prefs.repeat_mode !== undefined) stmts.setPref.run("repeat_mode", prefs.repeat_mode);
	if (prefs.shuffle !== undefined) stmts.setPref.run("shuffle", String(prefs.shuffle));
	if (prefs.last_track_id !== undefined) stmts.setPref.run("last_track_id", String(prefs.last_track_id ?? ""));
}

export function getTrackCount(folderId: number): number {
	const tracks = stmts.getTracksByFolder.all(folderId) as Track[];
	return tracks.length;
}
