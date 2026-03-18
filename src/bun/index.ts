import Electrobun, { BrowserWindow, BrowserView, ApplicationMenu, ContextMenu, Utils, Updater } from "electrobun/bun";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import type { MusicPlayerRPC, ScanProgress } from "./rpc";
import * as db from "./db";
import { scanFolder } from "./scanner";

// --- Audio file server ---
const MIME_MAP: Record<string, string> = {
	".mp3": "audio/mpeg",
	".wav": "audio/wav",
	".flac": "audio/flac",
	".ogg": "audio/ogg",
	".aac": "audio/aac",
	".m4a": "audio/mp4",
	".wma": "audio/x-ms-wma",
	".aiff": "audio/aiff",
	".aif": "audio/aiff",
	".opus": "audio/opus",
	".webm": "audio/webm",
};

const audioServer = Bun.serve({
	port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		if (url.pathname !== "/audio") {
			return new Response("Not found", { status: 404 });
		}

		const filePath = url.searchParams.get("p");
		if (!filePath) {
			return new Response("Missing path", { status: 400 });
		}

		let fileInfo;
		try {
			fileInfo = await stat(filePath);
		} catch {
			return new Response("File not found", { status: 404 });
		}

		const fileSize = fileInfo.size;
		const ext = extname(filePath).toLowerCase();
		const contentType = MIME_MAP[ext] || "application/octet-stream";
		const rangeHeader = req.headers.get("range");

		if (rangeHeader) {
			const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
			if (match) {
				const start = parseInt(match[1], 10);
				const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
				const chunkSize = end - start + 1;

				const file = Bun.file(filePath);
				const slice = file.slice(start, end + 1);

				return new Response(slice, {
					status: 206,
					headers: {
						"Content-Type": contentType,
						"Content-Length": String(chunkSize),
						"Content-Range": `bytes ${start}-${end}/${fileSize}`,
						"Accept-Ranges": "bytes",
						"Access-Control-Allow-Origin": "*",
					},
				});
			}
		}

		const file = Bun.file(filePath);
		return new Response(file, {
			headers: {
				"Content-Type": contentType,
				"Content-Length": String(fileSize),
				"Accept-Ranges": "bytes",
				"Access-Control-Allow-Origin": "*",
			},
		});
	},
});

const audioPort = audioServer.port;
console.log(`Audio server running on port ${audioPort}`);

// --- Helper to send messages to webview (type cast needed due to Electrobun types) ---
function sendToWebview(method: string, payload: any) {
	if (!mainWindowRef) return;
	const rpc = mainWindowRef.webview?.rpc as any;
	if (rpc?.send) {
		const sendFn = rpc.send;
		if (typeof sendFn === "function") {
			sendFn(method, payload);
		} else if (typeof sendFn[method] === "function") {
			sendFn[method](payload);
		}
	}
}

// --- RPC ---
let mainWindowRef: BrowserWindow | null = null;

const rpc = BrowserView.defineRPC<MusicPlayerRPC>({
	handlers: {
		requests: {
			scanFolder: async ({ path }: { path: string }) => {
				const result = await scanFolder(path, (progress: ScanProgress) => {
					sendToWebview("scanProgress", progress);
				});
				sendToWebview("scanComplete", result);
				return result;
			},
			pickAndScanFolder: async () => {
				const paths = await Utils.openFileDialog({
					canChooseFiles: false,
					canChooseDirectory: true,
					allowsMultipleSelection: false,
				});
				if (!paths || paths.length === 0) return null;

				const folderPath = paths[0];
				const result = await scanFolder(folderPath, (progress: ScanProgress) => {
					sendToWebview("scanProgress", progress);
				});
				sendToWebview("scanComplete", result);
				return result;
			},
			getFolders: () => db.getAllFolders(),
			removeFolder: ({ id }: { id: number }) => db.deleteFolder(id),
			getTracks: ({ folder_id }: { folder_id?: number }) => db.getAllTracks(folder_id),
			getTrackArt: ({ id }: { id: number }) => db.getTrackArt(id),
			searchTracks: ({ query }: { query: string }) => db.searchTracks(query),
			getQueue: () => db.getQueue(),
			saveQueue: ({ track_ids }: { track_ids: number[] }) => {
				db.saveQueue(track_ids);
				return true;
			},
			getPreferences: () => db.getPreferences(),
			savePreferences: (prefs: any) => {
				db.savePreferences(prefs);
				return true;
			},
			getAudioPort: () => audioPort,
			showTrackContextMenu: ({ track_id }: { track_id: number }) => {
				ContextMenu.showContextMenu([
					{ label: "Play", action: `play:${track_id}` },
					{ label: "Play Next", action: `play-next:${track_id}` },
					{ label: "Add to Queue", action: `add-queue:${track_id}` },
					{ type: "separator" },
					{ label: "Show in Finder", action: `show-finder:${track_id}` },
				]);
				return true;
			},
			setMiniPlayer: ({ enabled }: { enabled: boolean }) => {
				if (!mainWindowRef) return false;
				if (enabled) {
					mainWindowRef.setSize(350, 130);
				} else {
					mainWindowRef.setSize(1100, 750);
				}
				return true;
			},
		},
		messages: {},
	},
});

// --- Application Menu ---
ApplicationMenu.setApplicationMenu([
	{
		submenu: [
			{ label: "About Pulse", role: "hide" },
			{ type: "separator" },
			{ label: "Quit Pulse", role: "quit" },
		],
	},
	{
		label: "File",
		submenu: [
			{ label: "Open Folder...", action: "open-folder", accelerator: "o" },
			{ type: "separator" },
			{ label: "Quit", role: "quit" },
		],
	},
	{
		label: "Playback",
		submenu: [
			{ label: "Play / Pause", action: "play-pause", accelerator: "Space" },
			{ label: "Next Track", action: "next-track", accelerator: "n" },
			{ label: "Previous Track", action: "prev-track", accelerator: "p" },
			{ type: "separator" },
			{ label: "Skip Forward 10s", action: "skip-forward" },
			{ label: "Skip Backward 10s", action: "skip-backward" },
			{ type: "separator" },
			{ label: "Volume Up", action: "volume-up" },
			{ label: "Volume Down", action: "volume-down" },
		],
	},
	{
		label: "View",
		submenu: [
			{ label: "Mini Player", action: "toggle-mini-player", accelerator: "m" },
		],
	},
	{
		label: "Edit",
		submenu: [
			{ role: "undo" },
			{ role: "redo" },
			{ type: "separator" },
			{ role: "cut" },
			{ role: "copy" },
			{ role: "paste" },
			{ role: "selectAll" },
		],
	},
]);

Electrobun.events.on("application-menu-clicked", (e) => {
	const action = e.data.action;
	if (action) {
		sendToWebview("menuAction", { action });
	}
});

Electrobun.events.on("context-menu-clicked", (e: any) => {
	const action = e.data?.action as string;
	if (!action) return;

	if (action.startsWith("show-finder:")) {
		const trackId = parseInt(action.split(":")[1], 10);
		const track = db.getTrackById(trackId);
		if (track) Utils.showItemInFolder(track.path);
		return;
	}

	// Forward other context menu actions to webview
	sendToWebview("menuAction", { action });
});

// --- Dev server detection ---
const DEV_SERVER_PORT = 5173;
const DEV_SERVER_URL = `http://localhost:${DEV_SERVER_PORT}`;

async function getMainViewUrl(): Promise<string> {
	const channel = await Updater.localInfo.channel();
	if (channel === "dev") {
		try {
			await fetch(DEV_SERVER_URL, { method: "HEAD" });
			console.log(`HMR enabled: Using Vite dev server at ${DEV_SERVER_URL}`);
			return DEV_SERVER_URL;
		} catch {
			// Vite not running, use bundled
		}
	}
	return "views://mainview/index.html";
}

// --- Create window ---
const url = await getMainViewUrl();

const mainWindow = new BrowserWindow({
	title: "Pulse",
	url,
	rpc,
	frame: {
		width: 1100,
		height: 750,
		x: 150,
		y: 100,
	},
});

mainWindowRef = mainWindow;

console.log("Pulse music player started!");
