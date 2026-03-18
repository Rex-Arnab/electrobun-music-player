# Pulse

A lightweight desktop music player built with [Electrobun](https://electrobun.dev) (Bun runtime + native webview). Scans local folders for audio files, extracts metadata and album art, and provides full playback with queue management.

![Pulse Music Player](https://img.shields.io/badge/Electrobun-1.16.0-blue) ![Bun](https://img.shields.io/badge/Bun-1.3+-orange) ![License](https://img.shields.io/badge/license-MIT-green)

## Features

- **Folder scanning** — recursively finds audio files and extracts metadata (title, artist, album, genre, year, duration) via `music-metadata`
- **Album art** — extracted from ID3 tags, displayed in library and player bar
- **Playback** — HTML5 Audio with local HTTP server, Range request support for seeking
- **Queue management** — add, remove, reorder; persisted across sessions
- **Shuffle & repeat** — Fisher-Yates shuffle, repeat none/one/all
- **Search** — debounced real-time filtering by title, artist, or album
- **Native context menu** — right-click tracks for Play, Play Next, Add to Queue, Show in Finder
- **Mini player** — compact 350x130 window with album art, controls, and progress
- **Keyboard shortcuts** — Space (play/pause), arrows (skip), Cmd+arrows (volume)
- **Application menu** — File > Open Folder, Playback controls, View > Mini Player
- **SQLite persistence** — folders, tracks, queue, and preferences stored locally
- **~19MB DMG** — compared to 150MB+ for Electron apps

## Supported Audio Formats

MP3, WAV, FLAC, OGG, AAC, M4A, WMA, AIFF, AIF, Opus, WebM

## Getting Started

### Prerequisites

- [Bun](https://bun.sh) 1.3+
- macOS, Windows, or Linux

### Install & Run

```bash
git clone https://github.com/Rex-Arnab/electrobun-music-player.git
cd electrobun-music-player
bun install
bun run start
```

### Development

```bash
# Without HMR (rebuilds on file changes)
bun run dev

# With HMR (Vite dev server + Electrobun)
bun run dev:hmr
```

## Building

### macOS (current platform)

```bash
bun run build:canary
```

Outputs:
- `build/canary-macos-arm64/Pulse-canary.app` — macOS app bundle
- `artifacts/canary-macos-arm64-Pulse-canary.dmg` — distributable DMG (~19MB)

### Cross-platform

Electrobun supports macOS (ARM64/x64), Windows (x64), and Linux (x64/ARM64). Cross-compilation must be done on the target platform or via CI/CD:

| Platform | Engine | Build on |
|----------|--------|----------|
| macOS | WebKit (WKWebView) | macOS |
| Windows | Edge WebView2 | Windows |
| Linux | WebKitGTK | Linux |

For automated builds, use GitHub Actions with platform-specific runners:

```yaml
# .github/workflows/build.yml
jobs:
  build:
    strategy:
      matrix:
        os: [macos-latest, windows-latest, ubuntu-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install
      - run: bun run build:canary
      - uses: actions/upload-artifact@v4
        with:
          name: pulse-${{ matrix.os }}
          path: artifacts/
```

## Project Structure

```
src/
  bun/
    index.ts      # Main process: window, audio server, RPC, menus
    db.ts         # SQLite database (folders, tracks, queue, preferences)
    scanner.ts    # Recursive folder scan + metadata extraction
    rpc.ts        # Shared RPC type definitions
  mainview/
    index.html    # Player UI layout + mini player
    main.ts       # Audio engine, playback, queue, search, UI logic
    style.css     # Custom scrollbars, range inputs, animations
```

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Space` | Play / Pause |
| `Right Arrow` | Skip forward 10s |
| `Left Arrow` | Skip backward 10s |
| `Cmd+Up` | Volume up |
| `Cmd+Down` | Volume down |
| `Cmd+O` | Open folder |
| `Cmd+M` | Toggle mini player |
| `Cmd+N` | Next track |
| `Cmd+P` | Previous track |

## Tech Stack

- **[Electrobun](https://electrobun.dev)** — desktop runtime (Bun + native webview)
- **[Bun](https://bun.sh)** — JavaScript runtime with built-in SQLite
- **[music-metadata](https://github.com/borewit/music-metadata)** — audio metadata extraction
- **[Tailwind CSS v4](https://tailwindcss.com)** — styling via Vite plugin
- **Vanilla TypeScript** — no UI framework

## License

MIT
