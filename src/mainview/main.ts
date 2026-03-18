import "./style.css";
import { Electroview } from "electrobun/view";
import type { MusicPlayerRPC, Track, Folder, Preferences, ScanProgress } from "../bun/rpc";

// --- State ---
let audioPort = 0;
let tracks: Track[] = [];
let folders: Folder[] = [];
let queue: number[] = []; // track IDs
let queueIndex = -1;
let currentTrack: Track | null = null;
let isPlaying = false;
let preferences: Preferences = { volume: 0.8, repeat_mode: "none", shuffle: false, last_track_id: null };
let activeFolderId: number | undefined = undefined;
let searchDebounce: ReturnType<typeof setTimeout> | null = null;
let isMiniPlayer = false;

const audio = new Audio();
audio.preload = "auto";

// --- RPC Setup ---
const rpc = Electroview.defineRPC<MusicPlayerRPC>({
	handlers: {
		requests: {},
		messages: {
			scanProgress: (data: ScanProgress) => {
				showScanProgress(data);
			},
			scanComplete: (data: { folder_id: number; track_count: number }) => {
				hideScanProgress();
				loadFolders();
				loadTracks();
			},
			menuAction: (data: { action: string }) => {
				handleMenuAction(data.action);
			},
		},
	},
});

const electroview = new Electroview({ rpc });

// --- DOM refs ---
const $ = (id: string) => document.getElementById(id)!;
const searchInput = $("search-input") as HTMLInputElement;
const addFolderBtn = $("add-folder-btn");
const showAllBtn = $("show-all-btn");
const folderListEl = $("folder-list");
const trackListEl = $("track-list");
const trackListTitle = $("track-list-title");
const trackCountEl = $("track-count");
const queueToggle = $("queue-toggle");
const queuePanel = $("queue-panel");
const queueListEl = $("queue-list");
const queueCountEl = $("queue-count");
const clearQueueBtn = $("clear-queue-btn");
const scanStatus = $("scan-status");
const scanText = $("scan-text");
const scanBar = $("scan-bar");
const playBtn = $("play-btn");
const playIcon = $("play-icon");
const pauseIcon = $("pause-icon");
const prevBtn = $("prev-btn");
const nextBtn = $("next-btn");
const shuffleBtn = $("shuffle-btn");
const repeatBtn = $("repeat-btn");
const progressBar = $("progress-bar") as HTMLInputElement;
const timeCurrent = $("time-current");
const timeTotal = $("time-total");
const volumeSlider = $("volume-slider") as HTMLInputElement;
const volumeIconBtn = $("volume-icon-btn");
const volIcon = $("vol-icon");
const volMuteIcon = $("vol-mute-icon");
const playerTitle = $("player-title");
const playerArtist = $("player-artist");
const playerArt = $("player-art");
const miniPlayerBtn = $("mini-player-btn");
const miniPlayerEl = $("mini-player");
const miniExpandBtn = $("mini-expand-btn");
const miniArt = $("mini-art");
const miniTitle = $("mini-title");
const miniArtist = $("mini-artist");
const miniPlayBtn = $("mini-play-btn");
const miniPlayIcon = $("mini-play-icon");
const miniPauseIcon = $("mini-pause-icon");
const miniPrevBtn = $("mini-prev-btn");
const miniNextBtn = $("mini-next-btn");
const miniProgress = $("mini-progress") as HTMLInputElement;
const fullView = $("app"); // contains header, main content, player bar

// --- Helpers ---
function formatTime(seconds: number): string {
	if (!isFinite(seconds) || seconds < 0) return "0:00";
	const m = Math.floor(seconds / 60);
	const s = Math.floor(seconds % 60);
	return `${m}:${s.toString().padStart(2, "0")}`;
}

// --- RPC calls ---
async function rpcRequest(method: string, params: any = {}): Promise<any> {
	return (electroview.rpc as any).request[method](params);
}

// --- Folder management ---
async function loadFolders() {
	folders = await rpcRequest("getFolders");
	renderFolders();
}

function renderFolders() {
	folderListEl.innerHTML = folders.map(f => `
		<div class="group flex items-center gap-1 px-3 py-1.5 text-xs rounded-md cursor-pointer transition-colors ${f.id === activeFolderId ? "bg-slate-800/70 text-white" : "text-slate-400 hover:bg-slate-800/40 hover:text-slate-300"}" data-folder-id="${f.id}">
			<svg class="w-3.5 h-3.5 flex-shrink-0 text-slate-500" fill="currentColor" viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>
			<span class="truncate flex-1" title="${escapeHtml(f.path)}">${escapeHtml(f.path.split("/").pop() || f.path)}</span>
			<span class="text-[10px] text-slate-600">${f.track_count}</span>
			<button class="remove-folder-btn hidden group-hover:block text-slate-600 hover:text-red-400 ml-1" data-folder-id="${f.id}" title="Remove folder">
				<svg class="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
			</button>
		</div>
	`).join("");

	folderListEl.querySelectorAll("[data-folder-id]").forEach(el => {
		const folderId = parseInt(el.getAttribute("data-folder-id")!, 10);
		el.addEventListener("click", (e) => {
			if ((e.target as HTMLElement).closest(".remove-folder-btn")) return;
			activeFolderId = folderId;
			const folder = folders.find(f => f.id === folderId);
			trackListTitle.textContent = folder ? (folder.path.split("/").pop() || folder.path) : "Tracks";
			loadTracks();
			renderFolders();
		});
	});

	folderListEl.querySelectorAll(".remove-folder-btn").forEach(btn => {
		btn.addEventListener("click", async (e) => {
			e.stopPropagation();
			const folderId = parseInt((btn as HTMLElement).getAttribute("data-folder-id")!, 10);
			await rpcRequest("removeFolder", { id: folderId });
			if (activeFolderId === folderId) activeFolderId = undefined;
			loadFolders();
			loadTracks();
		});
	});
}

// --- Track list ---
async function loadTracks() {
	tracks = await rpcRequest("getTracks", { folder_id: activeFolderId });
	renderTracks();
}

function renderTracks() {
	trackCountEl.textContent = `${tracks.length} track${tracks.length !== 1 ? "s" : ""}`;
	trackListEl.innerHTML = tracks.map(t => `
		<div class="track-row grid grid-cols-[1fr_1fr_1fr_80px] gap-2 px-4 py-2 cursor-pointer border-b border-slate-800/20 ${currentTrack?.id === t.id ? "active" : ""}" data-track-id="${t.id}">
			<div class="flex items-center gap-2 min-w-0">
				<div class="w-8 h-8 rounded bg-slate-800 art-placeholder flex-shrink-0 overflow-hidden" data-art-id="${t.id}">
					${t.has_art ? "" : '<svg class="w-3.5 h-3.5 text-slate-600" fill="currentColor" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>'}
				</div>
				<span class="text-sm truncate ${currentTrack?.id === t.id ? "text-blue-400" : "text-slate-200"}">${escapeHtml(t.title)}</span>
			</div>
			<span class="text-sm text-slate-400 truncate self-center">${escapeHtml(t.artist)}</span>
			<span class="text-sm text-slate-500 truncate self-center">${escapeHtml(t.album)}</span>
			<span class="text-xs text-slate-500 text-right self-center tabular-nums">${formatTime(t.duration)}</span>
		</div>
	`).join("") || '<div class="flex flex-col items-center justify-center h-full text-slate-600 text-sm"><p>No tracks found</p><p class="text-xs mt-1">Add a folder to get started</p></div>';

	// Load album art for visible tracks
	loadVisibleArt();

	trackListEl.querySelectorAll(".track-row").forEach(el => {
		const trackId = parseInt(el.getAttribute("data-track-id")!, 10);
		el.addEventListener("click", () => playTrackById(trackId));
		el.addEventListener("contextmenu", (e) => {
			e.preventDefault();
			rpcRequest("showTrackContextMenu", { track_id: trackId });
		});
	});
}

async function loadVisibleArt() {
	const artEls = trackListEl.querySelectorAll("[data-art-id]");
	for (const el of artEls) {
		const trackId = parseInt(el.getAttribute("data-art-id")!, 10);
		const track = tracks.find(t => t.id === trackId);
		if (track?.has_art && !el.querySelector("img")) {
			const art = await rpcRequest("getTrackArt", { id: trackId });
			if (art) {
				(el as HTMLElement).innerHTML = `<img src="${art}" class="w-full h-full object-cover" />`;
			}
		}
	}
}

// --- Playback ---
function playTrackById(trackId: number) {
	const track = tracks.find(t => t.id === trackId);
	if (!track) return;
	playTrack(track);
}

function playTrack(track: Track) {
	currentTrack = track;
	const url = `http://localhost:${audioPort}/audio?p=${encodeURIComponent(track.path)}`;
	audio.src = url;
	audio.play();
	isPlaying = true;
	updatePlayButton();
	updatePlayerInfo();
	renderTracks();
	savePrefs({ last_track_id: track.id });
}

function togglePlayPause() {
	if (!currentTrack) {
		if (tracks.length > 0) playTrack(tracks[0]);
		return;
	}
	if (isPlaying) {
		audio.pause();
	} else {
		audio.play();
	}
	isPlaying = !isPlaying;
	updatePlayButton();
}

function playNext() {
	if (queue.length > 0) {
		queueIndex++;
		if (queueIndex >= queue.length) {
			if (preferences.repeat_mode === "all") {
				queueIndex = 0;
			} else {
				queueIndex = queue.length - 1;
				return;
			}
		}
		const trackId = queue[queueIndex];
		playTrackById(trackId);
		renderQueue();
		return;
	}

	if (!currentTrack || tracks.length === 0) return;
	const idx = tracks.findIndex(t => t.id === currentTrack!.id);
	let nextIdx: number;
	if (preferences.shuffle) {
		nextIdx = Math.floor(Math.random() * tracks.length);
	} else {
		nextIdx = idx + 1;
		if (nextIdx >= tracks.length) {
			if (preferences.repeat_mode === "all") nextIdx = 0;
			else return;
		}
	}
	playTrack(tracks[nextIdx]);
}

function playPrev() {
	if (audio.currentTime > 3) {
		audio.currentTime = 0;
		return;
	}

	if (queue.length > 0 && queueIndex > 0) {
		queueIndex--;
		playTrackById(queue[queueIndex]);
		renderQueue();
		return;
	}

	if (!currentTrack || tracks.length === 0) return;
	const idx = tracks.findIndex(t => t.id === currentTrack!.id);
	let prevIdx = idx - 1;
	if (prevIdx < 0) {
		if (preferences.repeat_mode === "all") prevIdx = tracks.length - 1;
		else { audio.currentTime = 0; return; }
	}
	playTrack(tracks[prevIdx]);
}

function skipForward() {
	audio.currentTime = Math.min(audio.currentTime + 10, audio.duration || 0);
}

function skipBackward() {
	audio.currentTime = Math.max(audio.currentTime - 10, 0);
}

function updatePlayButton() {
	playIcon.classList.toggle("hidden", isPlaying);
	pauseIcon.classList.toggle("hidden", !isPlaying);
	miniPlayIcon.classList.toggle("hidden", isPlaying);
	miniPauseIcon.classList.toggle("hidden", !isPlaying);
}

async function updatePlayerInfo() {
	if (!currentTrack) return;
	playerTitle.textContent = currentTrack.title;
	playerArtist.textContent = currentTrack.artist;
	miniTitle.textContent = currentTrack.title;
	miniArtist.textContent = currentTrack.artist;

	const artPlaceholder = '<svg class="w-5 h-5 text-slate-600" fill="currentColor" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>';

	if (currentTrack.has_art) {
		const art = await rpcRequest("getTrackArt", { id: currentTrack.id });
		if (art) {
			playerArt.innerHTML = `<img src="${art}" class="w-full h-full object-cover rounded-md" />`;
			miniArt.innerHTML = `<img src="${art}" class="w-full h-full object-cover rounded-lg" />`;
		}
	} else {
		playerArt.innerHTML = artPlaceholder;
		miniArt.innerHTML = artPlaceholder;
	}
}

// --- Queue ---
function addToQueue(trackId: number) {
	queue.push(trackId);
	if (queueIndex === -1) queueIndex = 0;
	renderQueue();
	saveQueueToDb();
}

function removeFromQueue(index: number) {
	queue.splice(index, 1);
	if (index < queueIndex) queueIndex--;
	if (queue.length === 0) queueIndex = -1;
	renderQueue();
	saveQueueToDb();
}

function clearQueue() {
	queue = [];
	queueIndex = -1;
	renderQueue();
	saveQueueToDb();
}

function renderQueue() {
	queueCountEl.textContent = String(queue.length);
	const items = queue.map((trackId, i) => {
		const t = tracks.find(tr => tr.id === trackId);
		if (!t) return "";
		return `
			<div class="flex items-center gap-2 px-3 py-2 text-xs border-b border-slate-800/20 ${i === queueIndex ? "bg-blue-950/30" : ""} hover:bg-slate-800/30 cursor-pointer" data-queue-idx="${i}">
				<span class="text-slate-600 w-4 text-right">${i + 1}</span>
				<div class="min-w-0 flex-1">
					<div class="truncate text-slate-300 ${i === queueIndex ? "text-blue-400" : ""}">${escapeHtml(t.title)}</div>
					<div class="truncate text-slate-500 text-[10px]">${escapeHtml(t.artist)}</div>
				</div>
				<button class="remove-queue-btn text-slate-600 hover:text-red-400" data-queue-idx="${i}">
					<svg class="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
				</button>
			</div>
		`;
	}).join("");
	queueListEl.innerHTML = items || '<div class="text-center text-slate-600 text-xs py-8">Queue is empty<br><span class="text-[10px]">Right-click a track to add</span></div>';

	queueListEl.querySelectorAll("[data-queue-idx]").forEach(el => {
		const idx = parseInt(el.getAttribute("data-queue-idx")!, 10);
		el.addEventListener("click", (e) => {
			if ((e.target as HTMLElement).closest(".remove-queue-btn")) return;
			queueIndex = idx;
			playTrackById(queue[idx]);
			renderQueue();
		});
	});
	queueListEl.querySelectorAll(".remove-queue-btn").forEach(btn => {
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			const idx = parseInt((btn as HTMLElement).getAttribute("data-queue-idx")!, 10);
			removeFromQueue(idx);
		});
	});
}

async function saveQueueToDb() {
	await rpcRequest("saveQueue", { track_ids: queue });
}

// --- Shuffle & Repeat ---
function toggleShuffle() {
	preferences.shuffle = !preferences.shuffle;
	updateShuffleButton();
	savePrefs({ shuffle: preferences.shuffle });
}

function updateShuffleButton() {
	shuffleBtn.classList.toggle("text-blue-400", preferences.shuffle);
	shuffleBtn.classList.toggle("text-slate-500", !preferences.shuffle);
}

function cycleRepeat() {
	const modes: Preferences["repeat_mode"][] = ["none", "all", "one"];
	const idx = modes.indexOf(preferences.repeat_mode);
	preferences.repeat_mode = modes[(idx + 1) % modes.length];
	updateRepeatButton();
	savePrefs({ repeat_mode: preferences.repeat_mode });
}

function updateRepeatButton() {
	repeatBtn.classList.toggle("text-blue-400", preferences.repeat_mode !== "none");
	repeatBtn.classList.toggle("text-slate-500", preferences.repeat_mode === "none");
	const label = preferences.repeat_mode === "one" ? "1" : "";
	repeatBtn.title = `Repeat: ${preferences.repeat_mode}`;
	// Show a small "1" badge for repeat one
	const existing = repeatBtn.querySelector(".repeat-badge");
	if (existing) existing.remove();
	if (preferences.repeat_mode === "one") {
		const badge = document.createElement("span");
		badge.className = "repeat-badge absolute text-[8px] font-bold text-blue-400";
		badge.textContent = "1";
		repeatBtn.style.position = "relative";
		repeatBtn.appendChild(badge);
	}
}

// --- Volume ---
function setVolume(val: number) {
	preferences.volume = Math.max(0, Math.min(1, val));
	audio.volume = preferences.volume;
	volumeSlider.value = String(Math.round(preferences.volume * 100));
	updateVolumeIcon();
}

function updateVolumeIcon() {
	const muted = audio.muted || preferences.volume === 0;
	volIcon.classList.toggle("hidden", muted);
	volMuteIcon.classList.toggle("hidden", !muted);
}

function toggleMute() {
	audio.muted = !audio.muted;
	updateVolumeIcon();
}

// --- Progress ---
let isSeeking = false;

function updateProgress() {
	if (isSeeking) return;
	const cur = audio.currentTime;
	const dur = audio.duration || 0;
	timeCurrent.textContent = formatTime(cur);
	timeTotal.textContent = formatTime(dur);
	if (dur > 0) {
		const pct = String((cur / dur) * 100);
		progressBar.value = pct;
		miniProgress.value = pct;
	}
}

// --- Scan progress ---
function showScanProgress(data: ScanProgress) {
	scanStatus.classList.remove("hidden");
	scanText.textContent = `Scanning: ${data.file} (${data.current}/${data.total})`;
	const pct = data.total > 0 ? (data.current / data.total) * 100 : 0;
	scanBar.style.width = `${pct}%`;
}

function hideScanProgress() {
	scanStatus.classList.add("hidden");
}

// --- Search ---
function onSearchInput() {
	if (searchDebounce) clearTimeout(searchDebounce);
	searchDebounce = setTimeout(async () => {
		const query = searchInput.value.trim();
		if (query.length === 0) {
			loadTracks();
			trackListTitle.textContent = activeFolderId ? (folders.find(f => f.id === activeFolderId)?.path.split("/").pop() || "Tracks") : "All Tracks";
			return;
		}
		tracks = await rpcRequest("searchTracks", { query });
		trackListTitle.textContent = `Search: "${query}"`;
		renderTracks();
	}, 300);
}

// --- Mini player ---
async function toggleMiniPlayer() {
	isMiniPlayer = !isMiniPlayer;
	await rpcRequest("setMiniPlayer", { enabled: isMiniPlayer });

	// Get all full-mode children (header, main content area, player bar)
	const header = fullView.querySelector("header")!;
	const mainContent = fullView.querySelector(".flex.flex-1.min-h-0")!;
	const playerBar = $("player-bar");

	if (isMiniPlayer) {
		header.classList.add("hidden");
		mainContent.classList.add("hidden");
		playerBar.classList.add("hidden");
		miniPlayerEl.classList.remove("hidden");
		miniPlayerEl.classList.add("flex");
	} else {
		header.classList.remove("hidden");
		mainContent.classList.remove("hidden");
		playerBar.classList.remove("hidden");
		miniPlayerEl.classList.add("hidden");
		miniPlayerEl.classList.remove("flex");
	}
}

// --- Menu actions ---
function handleMenuAction(action: string) {
	// Context menu actions (from native context menu)
	if (action.startsWith("play:")) {
		const trackId = parseInt(action.split(":")[1], 10);
		playTrackById(trackId);
		return;
	}
	if (action.startsWith("play-next:")) {
		const trackId = parseInt(action.split(":")[1], 10);
		// Insert after current queue position
		const insertAt = queueIndex >= 0 ? queueIndex + 1 : 0;
		queue.splice(insertAt, 0, trackId);
		if (queueIndex === -1) queueIndex = 0;
		renderQueue();
		saveQueueToDb();
		return;
	}
	if (action.startsWith("add-queue:")) {
		const trackId = parseInt(action.split(":")[1], 10);
		addToQueue(trackId);
		return;
	}

	switch (action) {
		case "open-folder": addFolderBtn.click(); break;
		case "play-pause": togglePlayPause(); break;
		case "next-track": playNext(); break;
		case "prev-track": playPrev(); break;
		case "skip-forward": skipForward(); break;
		case "skip-backward": skipBackward(); break;
		case "volume-up": setVolume(preferences.volume + 0.05); savePrefs({ volume: preferences.volume }); break;
		case "volume-down": setVolume(preferences.volume - 0.05); savePrefs({ volume: preferences.volume }); break;
		case "toggle-mini-player": toggleMiniPlayer(); break;
	}
}

// --- Keyboard shortcuts (fallback) ---
function onKeyDown(e: KeyboardEvent) {
	const target = e.target as HTMLElement;
	if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;

	switch (e.code) {
		case "Space":
			e.preventDefault();
			togglePlayPause();
			break;
		case "ArrowRight":
			e.preventDefault();
			skipForward();
			break;
		case "ArrowLeft":
			e.preventDefault();
			skipBackward();
			break;
		case "ArrowUp":
			if (e.metaKey || e.ctrlKey) {
				e.preventDefault();
				setVolume(preferences.volume + 0.05);
				savePrefs({ volume: preferences.volume });
			}
			break;
		case "ArrowDown":
			if (e.metaKey || e.ctrlKey) {
				e.preventDefault();
				setVolume(preferences.volume - 0.05);
				savePrefs({ volume: preferences.volume });
			}
			break;
	}
}

// --- Preferences ---
async function savePrefs(partial: Partial<Preferences>) {
	Object.assign(preferences, partial);
	await rpcRequest("savePreferences", partial);
}

// --- Utility ---
function escapeHtml(str: string): string {
	const div = document.createElement("div");
	div.textContent = str;
	return div.innerHTML;
}

// --- Audio events ---
audio.addEventListener("timeupdate", updateProgress);
audio.addEventListener("ended", () => {
	if (preferences.repeat_mode === "one") {
		audio.currentTime = 0;
		audio.play();
		return;
	}
	playNext();
});
audio.addEventListener("play", () => { isPlaying = true; updatePlayButton(); });
audio.addEventListener("pause", () => { isPlaying = false; updatePlayButton(); });

// --- Event wiring ---
addFolderBtn.addEventListener("click", async () => {
	await rpcRequest("pickAndScanFolder");
});

showAllBtn.addEventListener("click", () => {
	activeFolderId = undefined;
	trackListTitle.textContent = "All Tracks";
	renderFolders();
	loadTracks();
});

queueToggle.addEventListener("click", () => {
	const isHidden = queuePanel.classList.contains("hidden");
	queuePanel.classList.toggle("hidden", !isHidden);
	queuePanel.classList.toggle("flex", isHidden);
	queueToggle.classList.toggle("bg-blue-600/20", isHidden);
	queueToggle.classList.toggle("text-blue-400", isHidden);
});

clearQueueBtn.addEventListener("click", clearQueue);
playBtn.addEventListener("click", togglePlayPause);
prevBtn.addEventListener("click", playPrev);
nextBtn.addEventListener("click", playNext);
shuffleBtn.addEventListener("click", toggleShuffle);
repeatBtn.addEventListener("click", cycleRepeat);
volumeIconBtn.addEventListener("click", toggleMute);

progressBar.addEventListener("mousedown", () => { isSeeking = true; });
progressBar.addEventListener("input", () => {
	const dur = audio.duration || 0;
	const val = parseFloat(progressBar.value);
	timeCurrent.textContent = formatTime((val / 100) * dur);
});
progressBar.addEventListener("change", () => {
	const dur = audio.duration || 0;
	audio.currentTime = (parseFloat(progressBar.value) / 100) * dur;
	isSeeking = false;
});

volumeSlider.addEventListener("input", () => {
	const val = parseInt(volumeSlider.value, 10) / 100;
	setVolume(val);
	savePrefs({ volume: preferences.volume });
});

searchInput.addEventListener("input", onSearchInput);
document.addEventListener("keydown", onKeyDown);

// Mini player events
miniPlayerBtn.addEventListener("click", toggleMiniPlayer);
miniExpandBtn.addEventListener("click", toggleMiniPlayer);
miniPlayBtn.addEventListener("click", togglePlayPause);
miniPrevBtn.addEventListener("click", playPrev);
miniNextBtn.addEventListener("click", playNext);
miniProgress.addEventListener("mousedown", () => { isSeeking = true; });
miniProgress.addEventListener("change", () => {
	const dur = audio.duration || 0;
	audio.currentTime = (parseFloat(miniProgress.value) / 100) * dur;
	isSeeking = false;
});

// --- Init ---
async function init() {
	audioPort = await rpcRequest("getAudioPort");
	preferences = await rpcRequest("getPreferences");

	setVolume(preferences.volume);
	updateShuffleButton();
	updateRepeatButton();

	await loadFolders();
	await loadTracks();

	// Restore queue
	const savedQueue = await rpcRequest("getQueue");
	if (savedQueue.length > 0) {
		queue = savedQueue.map((q: any) => q.track_id);
		renderQueue();
	}

	// Restore last track (don't autoplay)
	if (preferences.last_track_id) {
		const track = tracks.find(t => t.id === preferences.last_track_id);
		if (track) {
			currentTrack = track;
			audio.src = `http://localhost:${audioPort}/audio?p=${encodeURIComponent(track.path)}`;
			updatePlayerInfo();
			renderTracks();
		}
	}
}

init().catch(console.error);
