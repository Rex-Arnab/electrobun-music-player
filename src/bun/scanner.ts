import { readdir, stat } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import { parseFile } from "music-metadata";
import { insertTrack, addFolder, updateFolderScanTime, getTrackCount } from "./db";
import type { ScanProgress } from "./rpc";

const AUDIO_EXTENSIONS = new Set([
	".mp3", ".wav", ".flac", ".ogg", ".aac", ".m4a", ".wma", ".aiff", ".aif", ".opus", ".webm",
]);

async function collectAudioFiles(dir: string): Promise<string[]> {
	const files: string[] = [];

	async function walk(current: string) {
		let entries;
		try {
			entries = await readdir(current, { withFileTypes: true });
		} catch {
			return;
		}

		for (const entry of entries) {
			const fullPath = join(current, entry.name);
			if (entry.isDirectory()) {
				if (!entry.name.startsWith(".")) {
					await walk(fullPath);
				}
			} else if (entry.isFile()) {
				const ext = extname(entry.name).toLowerCase();
				if (AUDIO_EXTENSIONS.has(ext)) {
					files.push(fullPath);
				}
			}
		}
	}

	await walk(dir);
	return files;
}

export async function scanFolder(
	folderPath: string,
	onProgress?: (progress: ScanProgress) => void
): Promise<{ folder_id: number; track_count: number }> {
	const folderId = addFolder(folderPath);
	if (folderId === null) {
		throw new Error(`Failed to add folder: ${folderPath}`);
	}

	const audioFiles = await collectAudioFiles(folderPath);
	const total = audioFiles.length;

	for (let i = 0; i < audioFiles.length; i++) {
		const filePath = audioFiles[i];
		const ext = extname(filePath).toLowerCase();

		onProgress?.({
			folder: folderPath,
			current: i + 1,
			total,
			file: basename(filePath),
		});

		try {
			const metadata = await parseFile(filePath);
			const common = metadata.common;
			const format = metadata.format;

			let artBase64: string | null = null;
			if (common.picture && common.picture.length > 0) {
				const pic = common.picture[0];
				const b64 = Buffer.from(pic.data).toString("base64");
				artBase64 = `data:${pic.format};base64,${b64}`;
			}

			insertTrack({
				path: filePath,
				title: common.title || basename(filePath, ext),
				artist: common.artist || "Unknown Artist",
				album: common.album || "Unknown Album",
				genre: common.genre?.[0] || "",
				year: common.year || 0,
				duration: format.duration || 0,
				format: ext.slice(1),
				has_art: artBase64 !== null,
				art_base64: artBase64,
				folder_id: folderId,
			});
		} catch (err) {
			console.error(`Failed to parse: ${filePath}`, err);
			// Insert with minimal info on parse failure
			insertTrack({
				path: filePath,
				title: basename(filePath, ext),
				artist: "Unknown Artist",
				album: "Unknown Album",
				genre: "",
				year: 0,
				duration: 0,
				format: ext.slice(1),
				has_art: false,
				art_base64: null,
				folder_id: folderId,
			});
		}
	}

	updateFolderScanTime(folderId);
	const trackCount = getTrackCount(folderId);

	return { folder_id: folderId, track_count: trackCount };
}
