# MusicControl — Foundation Design (Sub-project 1)

Date: 2026-11-28
Status: Approved in brainstorming, pending spec review

## 1. Context and goals

A Raspberry Pi running **LibreELEC 12 (Kodi 21 "Omega", JSON-RPC v13)** is connected to an AVR (which is
also connected to the TV) and is used exclusively for music. The library is under 20k songs: hand-digitized,
hand-tagged MP3s, with many samplers, best-ofs and compilations, tagged **inconsistently** (some compilations
lack an album artist, so Kodi splits them up).

The users (German-speaking, technically literate IT project managers, but not programmers) control it from iPhones and iPads. Existing iOS Kodi remotes are
poorly designed, outdated and make the library hard to search.

**Product goal:** A touch-friendly, music-focused web interface for Kodi, inspired by Yatse, Spotify and
Apple Music, shipped as a Kodi webinterface addon.

**How users look for music:** mostly by **artist** and by **specific album/CD**, and often by remembering
the **cover art**, so a visually scannable album grid is essential.

### Overall roadmap (each sub-project gets its own spec → plan → implementation)

1. **Foundation** (this document)
2. Browsing breadth: artists, artist page ("appears on"), genres, search via Kodi filters
3. Queue & playback: queue view, reorder, play next / add to queue, party mode / shuffle all
4. Library mirror: IndexedDB sync of the full library, local fuzzy search (`MirrorRepository`)
5. Normalization: rebuilding split compilations, merging artist spelling variants

Strategy: phase 1 is a **thin client** (Kodi JSON-RPC queried live) behind a `LibraryRepository` seam
designed so that a **library mirror with normalization** (sub-projects 4–5) can replace it without UI
rewrites.

### Goals of this sub-project

- Installable Kodi webinterface addon zip, built from the repo
- Local, reproducible dev environment with a dockerized Kodi 21
- JSON-RPC client (WebSocket with HTTP fallback, reconnect), player state store, playback service
- `LibraryRepository` interface + `KodiLiveRepository`
- Design system basics, app shell (tab bar, mini-player, Now Playing sheet), home-screen web app, i18n (de/en)
- Vertical slice: **Album grid → Album detail → Play → Now Playing**, plus Settings

### Non-goals (this sub-project)

- Artists, genres, search, queue view (sub-projects 2–3)
- Local library mirror, normalization (sub-projects 4–5)
- Direct AVR control (volume goes through Kodi and CEC; AVR network APIs are out of scope)
- Offline support / service worker (not possible on a plain-HTTP LAN origin; not needed)
- Editing tags or individual library entries (triggering a full library scan/clean *is* in scope, see §3)
- Light theme
- Video features of any kind

## 2. Architecture

```
iPhone/iPad Safari (home-screen web app)
   │  static files: http://<pi>:8080/          (Kodi webserver, serves our addon)
   │  JSON-RPC:     ws://<pi>:9090/jsonrpc     (primary; receives notifications)
   │                http://<pi>:8080/jsonrpc   (fallback; same origin)
   │  artwork:      http://<pi>:8080/image/<urlencoded image:// url>
   ▼
Kodi 21 on LibreELEC 12 ──HDMI/CEC──▶ AVR
```

### Tech stack

- **Svelte 5** (runes) + **TypeScript** (strict) + **Vite**
- Plain SPA with a **small in-house hash router**, not SvelteKit. Kodi's webserver has no SPA fallback,
  so hash routes (`#/album/k:12`) are required, and SvelteKit's extra machinery is not justified.
- Vite `base: './'` (relative), so the app works both as the default webinterface (`/`) and under
  `/addons/webinterface.musiccontrol/`.
- **Paraglide JS** for i18n (compile-time, typed messages). Locales: `de` (default), `en`.
- Tests: **Vitest**, **@testing-library/svelte**, **Playwright** (WebKit, iPhone and iPad profiles).
- Tooling/tasks: **mise** (Node version pinning and tasks), npm as package manager.

### Module layout (`src/lib/`)

| Module | Responsibility | Depends on |
|---|---|---|
| `kodi/rpc` | `JsonRpcClient`: request/response correlation by id, per-request timeout (8 s), notification emitter, reconnect with exponential backoff (0.5 s → max 10 s). Transports: `WebSocketTransport`, `HttpTransport`, behind a `Transport` interface. | — |
| `kodi/api` | Thin typed wrappers for the methods we use: `Player.*`, `Playlist.*`, `AudioLibrary.*`, `Application.*`, `JSONRPC.Ping/Version`. Kodi response types live here. | `kodi/rpc` |
| `library` | Domain types (`Album`, `Artist`, `Track`), `LibraryRepository` interface, `KodiLiveRepository`, Kodi→domain mappers. | `kodi/api` |
| `playback` | `PlaybackService`: `playTracks(tracks, startIndex)`, `togglePause`, `next`, `previous`, `seek(seconds)`, `setShuffle`, `cycleRepeat`, `volumeUp`, `volumeDown`, `toggleMute`. | `kodi/api` |
| `player` | `PlayerStore` (runes-based class): connection-aware player state (current item, play/pause/stop, position, duration, shuffle, repeat, muted). Driven by notifications. Position runs on a local clock between events. | `kodi/api` |
| `artwork` | Converts Kodi `image://` URLs to `/image/` URLs (respecting the configured host), and creates placeholder data (initials + hue from a hash of the title). | — |
| `library/maintenance` | `LibraryMaintenanceStore`: scan/clean status (`idle` / `scanning` / `cleaning`) from notifications + resync, and `startScan()` / `startClean()`. | `kodi/api` |
| `connection` | Resolves host and ports (same origin by default, overrides in `localStorage`), owns the `JsonRpcClient` instance, exposes connection state and transport mode. | `kodi/rpc` |
| `i18n` | Paraglide setup, locale selection (setting > browser language > `de`). | — |
| `ui/` | Design tokens (CSS custom properties) and primitives: `IconButton`, `Slider`, `Sheet`, `AlbumTile`, `TrackRow`, `TabBar`, `MiniPlayer`, `AlphabetScrubber`, `Toast`, `ConnectionBanner`. | — |
| `router` | Hash router: route table, params, `navigate()`, back handling. | — |

Screens live in `src/routes/`: `Albums`, `Album`, `NowPlaying` (sheet), `Settings`.

Dependency rule: **`routes/` and `ui/` never import `kodi/*` directly.** They use `library`, `playback`,
`player`, `connection` and `artwork`. `ui/` primitives receive plain props and import nothing from
`lib/` except tokens and `i18n`.

### The `LibraryRepository` seam

```ts
interface LibraryRepository {
  getAlbums(): Promise<AlbumSummary[]>;     // all albums, minimal fields for the grid
  getAlbum(id: AlbumId): Promise<AlbumDetail>; // album + ordered tracks
}
```

Sub-project 2 adds methods for artists and search. Rules that keep the later switch to a mirror cheap:

1. **IDs are opaque strings.** Phase 1 encodes Kodi IDs as `k:<albumid>`, `k:<songid>`, `k:<artistid>`.
   Later, reconstructed entities may use other prefixes (e.g. `c:<hash>`). No code outside `library` parses IDs.
2. **Playback is always built from track lists, never from Kodi album IDs.** "Play album" means
   `playTracks(album.tracks, 0)`. Each `Track` carries the Kodi `songid` that `playback` needs, exposed
   through a `library` helper, so that `playback` itself never parses IDs.
3. **All artwork goes through `artwork`.**

### Domain types (phase 1)

```ts
type AlbumSummary = {
  id: AlbumId; title: string; displayArtist: string; year?: number;
  artwork?: ArtworkRef; sortTitle: string; sortArtist: string;
};
type AlbumDetail = AlbumSummary & {
  isCompilation: boolean; tracks: Track[]; totalDuration: number; discCount: number;
};
type Track = {
  id: TrackId; title: string; displayArtist: string; albumId: AlbumId;
  disc: number; trackNumber: number; duration: number; artwork?: ArtworkRef;
};
```

`sortTitle` and `sortArtist` are lowercased, with diacritics folded (ä→a, ß→ss) and a leading article
("The ", "Die ", "Der ", "Das ") removed. They drive sorting and the A–Z scrubber. Titles starting with a
digit or symbol go under `#`.

## 3. UX: the vertical slice

### App shell

- Portrait-first. The iPad gets more grid columns and the same navigation. Landscape works but has no
  separate layout.
- **Bottom tab bar:** *Alben* (Albums) and *Einstellungen* (Settings) in phase 1. The component supports 4–5 tabs.
- **Mini-player** above the tab bar whenever a player is active: thumbnail, title, artist, play/pause.
  Tapping it or swiping up opens **Now Playing** as a full-screen sheet; swiping down or tapping the close
  button dismisses it.
- **Dark theme** only. Touch targets ≥ 48 px. Respects `env(safe-area-inset-*)`. System font stack.
- **Home-screen web app:** `manifest.webmanifest` (`display: standalone`, icons, theme colour) plus
  `apple-mobile-web-app-capable` and `apple-touch-icon` meta tags. No service worker.

### Albums (`#/albums`, default route)

- Loads all albums with a single `AudioLibrary.GetAlbums` call, requesting only these properties:
  `title, displayartist, year, thumbnail, compilation`. Results are cached in memory for the session and
  refreshed on `AudioLibrary.OnScanFinished` and `OnCleanFinished`.
- Responsive cover grid: 2 columns on phones, then more up to 6 on large iPads, set with CSS grid
  `auto-fill` and a minimum tile width. Tile: square cover (or placeholder), title (1 line), artist (1 line).
- Thumbnails use `loading="lazy"`. Tiles use `content-visibility: auto` with an intrinsic size.
- **Sort:** album title (default) or artist. The choice is saved in `localStorage`.
- **A–Z scrubber** on the right edge: touch and drag jumps to the first tile of that letter group, and
  shows a large letter overlay while dragging.

### Album detail (`#/album/:id`)

- Header: large cover, title, album artist, year, track count, total duration.
- Buttons: **Abspielen** (Play) and **Zufällig** (Shuffle: plays the album shuffled from a random start
  using Kodi's playlist shuffle).
- Track list grouped by disc when `discCount > 1`. Each row shows track number, title, the track artist
  (only when it differs from the album artist, which is typical for compilations) and duration. Tapping a
  row plays the album starting from that track. The currently playing track is highlighted.

### Playback flow

`PlaybackService.playTracks(tracks, i)`:
1. `Playlist.Clear({playlistid: 0})`
2. `Playlist.Add({playlistid: 0, item: tracks.map(t => ({songid}))})`
3. `Player.Open({item: {playlistid: 0, position: i}})`

Shuffle: step 3 gets `options: {shuffled: true}`.

### Now Playing (sheet)

- Large cover, title, artist, album (tapping the album closes the sheet and navigates to it).
- Seek slider with elapsed/remaining time. Dragging only updates the label; releasing calls
  `Player.Seek`.
- Previous / Play-Pause / Next. Shuffle and repeat toggles (repeat cycles off → all → one).
- **Volume: − / + buttons and mute**, using `Application.SetVolume("decrement"/"increment")` and
  `Application.SetMute("toggle")`. No absolute slider, because volume is forwarded to the AVR via CEC and
  Kodi does not know the real level. This needs to be verified on the real Pi early (see §6). If
  `SetVolume` only changes Kodi's internal mixer instead of reaching the CEC peripheral, `PlaybackService`
  switches to `Input.ExecuteAction("volumeup"/"volumedown"/"mute")`, which goes through Kodi's action
  handling, where the CEC adapter intercepts volume keys. The choice is confined to `PlaybackService`.

### Settings (`#/settings`)

- Kodi host, HTTP port and WebSocket port. Empty means same origin / defaults (`location.host`, 9090).
- "Test connection" button: runs `JSONRPC.Ping` and `JSONRPC.Version` and shows the result.
- Current transport mode (WebSocket / HTTP polling), with a hint for enabling remote control if it's
  HTTP polling.
- Language: Automatic / Deutsch / English.
- **Library maintenance:**
  - *Bibliothek aktualisieren* (Update library) → `AudioLibrary.Scan`
  - *Bibliothek bereinigen* (Clean library) → `AudioLibrary.Clean` (asks for confirmation first, since it
    removes entries for missing files)
  - Each button shows a running indicator while its job is in progress. Both are disabled while either
    job runs.
  - State comes from `AudioLibrary.OnScanStarted/OnScanFinished/OnCleanStarted/OnCleanFinished`, so jobs
    started elsewhere (the TV UI, another device) are shown too.
  - On connect/resync, scan state is read via `XBMC.GetInfoBooleans(["Library.IsScanningMusic"])`. Kodi
    has no equivalent for clean, so a clean already running before connect is only shown once its
    finished event arrives. That's acceptable, and noted in the UI code.
  - When a scan or clean finishes, the album list cache is invalidated (see Albums).
- App version (from `package.json`) and Kodi version.

## 4. Data flow and state

- `connection` creates one `JsonRpcClient`. It tries the WebSocket first. If that fails on the first
  attempt, it uses `HttpTransport` and periodically retries the WebSocket (every 30 s).
- `PlayerStore` subscribes to notifications: `Player.OnPlay`, `OnResume`, `OnPause`, `OnStop`, `OnSeek`,
  `OnAVStart`, `OnPropertyChanged`, `Application.OnVolumeChanged`, `Playlist.OnClear/OnAdd/OnRemove`.
  Events trigger targeted refreshes (`Player.GetItem`, `Player.GetProperties`).
- **Position:** stored as `{basePosition, baseTimestamp, speed}`. The displayed value is derived from it,
  updated each `requestAnimationFrame` only while visible. A full resync happens every 15 s and on every event.
- **Full resync** (`GetActivePlayers` → `GetItem` + `GetProperties`, `Application.GetProperties`) runs on
  connect, on reconnect, and on `visibilitychange` → visible.
- In HTTP-polling mode, `PlayerStore` polls a full resync every 2 s while the page is visible, and stops
  polling while it's hidden.

## 5. Error handling

- **Connection states:** `connecting → connected → reconnecting → offline`. A WebSocket loss triggers
  backoff reconnects. Returning to the foreground triggers an immediate reconnect.
- **UI:**
  - A slim, non-blocking `ConnectionBanner` while `reconnecting`. Playback controls are disabled, and
    already-loaded screens stay browsable.
  - After 30 s in `offline`, a full-screen help card appears with *Erneut versuchen* (Retry) and a link
    to Settings.
- **RPC errors** are typed (`KodiRpcError` with code/message, `RpcTimeoutError`, `TransportError`).
  User-triggered actions that fail show a toast, e.g. "Wiedergabe fehlgeschlagen" (playback failed).
  Errors are never swallowed silently. Background refresh failures are logged to the console and retried
  at the next resync.
- **Missing artwork:** a deterministic placeholder (initials on a hue derived from a hash of the title).
  A broken image URL (`onerror`) also falls back to the placeholder.
- **Empty library:** the Albums screen shows an explanatory empty state.

## 6. Dev environment and deployment

### Local Kodi (Docker)

- `docker/kodi/Dockerfile`: Kodi 21 (Omega), headless under Xvfb, with a null audio sink and a
  pre-seeded `guisettings.xml`:
  - webserver on port 8080, no auth
  - "allow remote control from applications on this/other systems" enabled (WebSocket on 9090)
  - a music source pointing at `/music`
- `docker-compose.yml` with two **library profiles**, each with its own Kodi userdata volume so their
  databases never mix:
  - **`sample`**: mounts the generated sample library. Deterministic; used by E2E tests.
  - **`personal`**: mounts `${MUSIC_DIR:-~/Music}` **read-only**. For manual verification.
- A library scan is triggered over JSON-RPC (`AudioLibrary.Scan`) by a mise task, which waits for
  `OnScanFinished`.
- Our addon can be loaded from `dist/` (mounted as the addon directory), so the app can also be tested as
  Kodi serves it, not only through Vite.

### Sample library generator

`tools/sample-library/`: reads `library.yaml` and writes short (~5 s) silent MP3s with ffmpeg, tagged
and with covers embedded via mutagen (Python, run through `uv`). The fixture deliberately contains:
- a properly tagged compilation (album artist "Various Artists", compilation flag)
- a sampler **without** an album artist (Kodi will split it)
- one artist appearing on several samplers and on their own album
- artist spelling variants ("ABBA" / "Abba")
- a multi-disc album
- albums without a cover
- titles with umlauts and leading articles

### Vite dev server

The dev server proxies `/jsonrpc` (HTTP and WS upgrade) and `/image` to the local Kodi, with the target
taken from `KODI_URL` (default `http://localhost:8080`). The WebSocket goes to the proxy in dev so the
app always connects to the same origin. The `connection` module's "same origin" default covers this.

### mise tasks

`dev`, `kodi:up [sample|personal]`, `kodi:down`, `kodi:scan`, `sample:generate`, `test`, `test:e2e`,
`lint`, `check` (svelte-check + tsc), `build`, `package`.

### Packaging & deployment

- `addon/addon.xml.template`: id `webinterface.musiccontrol`, extension point `xbmc.gui.webinterface`
  (`type="static"`, `library="index.html"`), version filled in from `package.json`. The first plan task
  checks the exact attributes against Kodi 21's addon schema and an existing webinterface (Chorus2).
- `mise run package` builds and creates `webinterface.musiccontrol-<version>.zip`, with the folder
  structure Kodi expects for "Install from zip."
- `docs/deploy.md` covers installing on the Pi, setting the addon as the default webinterface, and
  enabling remote control.
- **Early real-device check:** install the first packaged build on the Pi and verify that the WebSocket
  connects, that playback works, and that **volume up/down/mute is forwarded to the AVR via CEC**.

## 7. Testing strategy

- **TDD** for all `src/lib/` modules.
- **Unit (Vitest):**
  - `JsonRpcClient` with a fake transport: id correlation, timeouts, notification dispatch, reconnect
    and backoff (fake timers)
  - mappers, using recorded Kodi 21 JSON fixtures (`tests/fixtures/kodi/`)
  - sort-key normalization
  - `PlaybackService` call sequences
  - `PlayerStore` reducing scripted notification streams, including position interpolation
  - artwork URL helper and placeholder
  - router
  - `LibraryMaintenanceStore`: state transitions from notification streams, resync via `GetInfoBooleans`,
    buttons disabled while a job runs
- **Component (Vitest + @testing-library/svelte):** `AlbumTile`, `TrackRow`, `AlphabetScrubber`,
  `MiniPlayer`, `ConnectionBanner`.
- **E2E (Playwright, WebKit, iPhone 13 and iPad profiles)** against dockerized Kodi with the `sample`
  library: albums grid loads → open the multi-disc album → tap track 3 → mini-player and Now Playing show
  it → pause → next. Plus: the connection banner appears when Kodi stops and disappears after restart. Plus: triggering a scan from Settings shows the running
  indicator until `OnScanFinished`.
- **Manual:** the `personal` profile (`~/Music`) and the real Pi before each release.
- CI is out of scope for this sub-project. Everything runs locally through mise tasks.

## 8. Repository layout

```
addon/                 addon.xml.template, icon, fanart
docker/kodi/           Dockerfile, seeded userdata
docker-compose.yml
docs/                  deploy.md, superpowers/specs, superpowers/plans
messages/              de.json, en.json (Paraglide)
src/
  lib/{kodi/rpc,kodi/api,library,playback,player,artwork,connection,i18n,router}/
  ui/                  tokens.css, primitives
  routes/              Albums, Album, NowPlaying, Settings
  App.svelte, main.ts
tests/{unit,component,e2e,fixtures}/
tools/sample-library/  library.yaml, generator
mise.toml, package.json, vite.config.ts, tsconfig.json, playwright.config.ts
```

## 9. Success criteria

1. `mise run package` produces a zip that installs on LibreELEC 12 and, when set as the webinterface,
   loads on an iPhone and an iPad in Safari and as a home-screen web app.
2. On the real library, the album grid loads and scrolls smoothly on an iPad, and the A–Z scrubber jumps
   correctly.
3. An album can be played from any track. Now Playing reflects state changes made elsewhere (e.g. the TV
   remote) within 1 s over WebSocket.
4. Volume −/+ and mute reach the AVR via CEC.
5. A library scan and a clean can be started from Settings; their progress state is shown, including for
   jobs started from the TV UI.
6. After the iOS app is backgrounded and resumed, the connection and player state recover without a
   manual reload.
7. All unit, component and E2E tests pass, and `mise run check` is clean.
