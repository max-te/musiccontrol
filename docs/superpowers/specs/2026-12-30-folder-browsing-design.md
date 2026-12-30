# MusicControl — Folder Browsing Design

Date: 2026-12-30
Status: Approved (with tagging-audit additions noted below)
Builds on: [Library tab design](2026-12-14-library-tab-design.md),
[Queue design](2026-11-29-queue-design.md),
[Desktop layout design](2026-12-22-desktop-layout-design.md)

## 1. Intent and goals

Add a way to browse Kodi's configured music sources and folders directly, independently of the
scanned music library.

The primary reason is browsing files that have not been scanned into the library or tagged properly,
in order to spot where better tagging is needed.

### Goals

- List Kodi's music sources and browse their folders and subfolders on demand.
- Show the actual filename and folder name rather than masking them behind parsed tags, and make it
  obvious whether each file is scanned in the library.
- Play a folder's audio files (all, shuffled, or starting from a tapped file) and queue individual
  files or whole folders (play next, add to queue) regardless of library membership.
- Offer library-only actions (add to playlist, go to album, go to artist) when a file resolves to a
  library song, and hide them otherwise.
- Offer **Go to folder** in a track's action menu across albums, artists, search results,
  playlists, and the queue (including unscanned files in the queue), linking directly back to the
  file's containing folder.
- Integrate with the existing navigation (Library page on phones, Sidebar on wide windows),
  bookmarkable URLs, browser back/swipe-back, and per-entry scroll memory.

### Non-goals

- Recursive playback across subfolders.
- Adding unscanned files to saved `.m3u` playlists (would require playlist helper changes).
- Editing, renaming, moving, deleting, or editing tags of files on disk.
- Caching directory listings in the offline library mirror.
- Treating playlist files (`.m3u`, etc.) inside music folders as playable folders or albums.

### Anti-goals

- Hiding a file's raw filename behind a library title, which defeats spotting poorly tagged files.
- Breaking existing library-only playback, queue, or playlist flows.
- Adding a fourth tab to the phone bottom bar.
- Importing `src/lib/kodi` from `src/routes/` or `src/ui/` (enforced by `oxlint.config.ts`).

## 2. Constraints

- Works over both HTTP and WebSocket JSON-RPC transports (`Files.GetSources` and
  `Files.GetDirectory` require neither WebSocket nor the playlist helper addon).
- Kodi 21 returns `-32602 Invalid params` when `Files.GetDirectory` receives a missing or invalid
  directory path.
- Kodi 21 `Files.GetDirectory` with `media: "music"` returns `.m3u` playlist files with
  `filetype: "directory"`; the file mapper skips entries whose path ends in a playlist extension
  (`.m3u`, `.m3u8`, `.pls`, `.xsp`, `.cue`).
- For files present in the library, Kodi returns `type: "song"` and a numeric `id` when
  `Files.GetDirectory` requests song properties; when the local mirror is loaded,
  `library.tracksByFile()` also maps exact Kodi file paths to `Track` records. Checking the mirror
  first (when available) and falling back to Kodi's returned song fields identifies scanned vs.
  unscanned files reliably on both transports.
- Exact `Files.GetDirectory` response fields and multi-item `Playlist.Add` / `Playlist.Insert` with
  `{ file }` entries must be verified against dockerized Kodi 21 during parity/e2e testing.

## 3. Approaches

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| A. Direct Kodi `Files.GetSources` + `Files.GetDirectory` with mixed `{ songid } \| { file }` playback and queue | Works over HTTP and WebSocket, always reflects disk state, no helper changes; needs live connection | Chosen |
| B. Mirror the filesystem tree in IndexedDB | Fast offline browsing, but duplicates Kodi's scan, adds sync complexity, and goes stale while fixing files/tags | Rejected |
| C. Extend the Python playlist helper addon to walk directories | Unnecessary addon and WebSocket dependency when Kodi already provides native `Files.*` RPC methods | Rejected |

## 4. Design

### Routes and navigation

- Route: `{ name: 'folders'; path: string | null }`.
  - `#/folders` lists Kodi's music sources (`path: null`).
  - `#/folders?path=<encoded>` lists a specific folder path. A query parameter avoids path-segment
    normalization issues with encoded slashes, SMB/NFS URIs, and Windows/POSIX separators.
- Phone bottom bar stays at three tabs. `libraryRoutes` in `App.svelte` includes `'folders'`.
- `Library.svelte` changes its mobile section grid from 3 columns to 2 (`repeat(2, minmax(0, 1fr))`)
  and adds a fourth tile: **Folders** (Lucide `Folder` icon).
- `Sidebar.svelte` adds **Folders** below Artists and before Playlists. `sidebar-current.ts` marks
  **Folders** active for `{ name: 'folders' }`.

### Tagging-audit additions (our call)

Because the primary goal is spotting files that are unscanned or poorly tagged, each file row shows:

- **Primary text:** the filename extracted from the file path (e.g. `01 - untitled.flac`).
- **Secondary text:**
  - When in the library: the library/tag summary (e.g. `Artist — Title` or `Artist — Album`), so a
    mismatch or missing tag next to the filename is immediately visible.
  - When **not** in the library: a **"Not in library"** label, followed by any tag metadata Kodi
    read from the file header (`artist — title`) if present.
- **Folder header count (our call):** shows the audio file count and, when greater than zero, the
  count of files not in the library (e.g. `12 files · 3 not in library`).

### Sources and folder listing

- Sources root (`path: null`):
  - Back button falls back to `{ name: 'library' }`.
  - Lists each source from `Files.GetSources({ media: 'music' })`, sorted with `compareKeys`,
    showing its label and path subtitle when the path differs from the label.
  - Empty state when Kodi has no music sources configured.
- Folder view (`path !== null`):
  - Back button navigates to the parent folder within the current source (or `#/folders` at a source
    root), with history fallback matching `BackButton.svelte`.
  - Breadcrumb trail starting at **Folders**, then the matching music source label, then each
    subfolder segment down to the current folder. If the path does not sit under any known source
    (e.g. opened from a bookmark), display the raw path with a link back to **Folders**.
  - Header offers **Play**, **Shuffle**, and a **More** menu (**Play next**, **Add to queue**) for
    the folder's audio files; disabled when disconnected or when the folder contains no audio files.
  - Subfolders listed first (sorted by label with `compareKeys`), followed by audio files (sorted
    by filename with `compareKeys`).
  - File rows display thumbnail artwork when provided (otherwise a music-file icon), filename,
    library/tag subtitle, duration when `duration > 0`, and a `…` action button.
  - Missing or inaccessible folder (`-32602`) shows a clear error message with a link back to
    **Folders**.

### Playback, queue, and track menu

- Introduce `PlayableItem` (`{ songid: number } | { file: string }`) in `src/lib/playback/`:
  - Library tracks map to `{ songid }`, preserving Kodi's play counts, library links, and metadata.
  - Unscanned files map to `{ file }`, playing directly without requiring a library entry.
- `KodiApi` adds:
  - `getMusicSources()` — `Files.GetSources({ media: 'music' })`.
  - `getDirectory(directory: string)` — `Files.GetDirectory({ directory, media: 'music', properties: FOLDER_FILE_PROPERTIES })`.
  - `playlistAddItems(items)` and `playlistInsertItems(position, items)` accepting
    `readonly KodiPlaylistItemRef[]` (`{ songid: number } | { file: string }`). Existing
    `playlistAddSongs` / `playlistInsert` delegate to them (or remain thin wrappers so existing unit
    tests stay intact).
- `PlaybackService` adds `playItems(items, startIndex = 0, options?: { shuffled?: boolean })`.
- `Queue` adds `playNextItems(items)` and `appendItems(items)` sharing the existing serialized
  command helper with `playNext` and `append`.
- Tapping a file row calls `playback.playItems(folderPlayableItems, index)`.
- `TrackMenu` gains a third target variant `{ file: FolderFile }` that reuses `ActionSheet`,
  `enqueueActions` (for `{ file }` or `{ songid }` items), `playlistAddActions` (only when the file
  resolves to a library song), and `navigationActions` (album/artist links only when present).

### Module boundary

- New module `src/lib/files/`:
  - `types.ts` — `MusicSource`, `FolderEntry`, `FolderSubdir`, `FolderFile`, `FolderListing`.
  - `paths.ts` — pure helpers for filename extraction, containing directory (`directoryOf`),
    normalized folder-path comparison (`sameFolderPath`), parent path, breadcrumb segments (handling
    both `/` and `\` separators, trailing slashes, and `smb://` / `nfs://` / POSIX roots), and
    playlist-extension filtering.
  - `mappers.ts` — maps Kodi source and directory entries into typed `MusicSource` / `FolderListing`,
    enriching files from `tracksByFile` when present and falling back to Kodi's returned song
    fields.
  - `files-service.ts` — wraps `KodiApi` (`getMusicSources`, `getDirectory`) and optional
    `tracksByFile` lookup.
- Existing `LibraryRepository` adds `getTrackFile(id: TrackId): Promise<string | null>` (implemented
  by `MirrorRepository` from stored `MirrorSong.file` and `KodiLiveRepository` via
  `AudioLibrary.GetSongDetails`), and `KodiApi` adds `'file'` to `PLAYER_ITEM_PROPERTIES` plus
  `getSongFile(songid)`.
- New route components:
  - `src/routes/Folders.svelte` — sources root and folder browser page.
  - `src/routes/folder-view.ts` — small pure helpers for folder row subtitles, counts, and menu
    mapping (if helpful to keep logic testable without mounting Svelte).

### Bidirectional link: Go to folder

- A single track's action menu (`TrackMenu`) offers **Go to folder**, opening
  `#/folders?path=<encoded directory>` for the track's containing folder.
- Because `Album`, `Artist`, `Search`, `Playlist`, and `QueueContent` all use `TrackMenu`, adding
  the action there covers every track list without changing those pages individually (except passing
  `file` through `QueueItem` / `QueueRow`).
- File path resolution:
  - **Library mirror:** `MirrorRepository.getTrackFile(id)` returns the already-stored
    `MirrorSong.file` with no RPC call.
  - **Live Kodi (no mirror):** `KodiLiveRepository.getTrackFile(id)` calls
    `AudioLibrary.GetSongDetails` with `properties: ['file']`, returning `null` on `-32602`.
  - **Queue items (including unscanned files):** `PLAYER_ITEM_PROPERTIES` adds `'file'`, and
    `QueueItem` / `QueueRow` carry optional `file?: string`, so **Go to folder** works even for
    unscanned files queued from a folder.
- Matches the existing `navigationActions` rule: **Go to folder** is omitted when the containing
  folder is already open (`route.name === 'folders'` with the same normalized path).

### Offline and live states

- Offline is handled by `App.svelte` showing `OfflineCard` (as on every page except Settings).
- Folder listings refresh on reconnect; scanned status refreshes when `library.onSnapshotChanged`
  fires (e.g. after a library scan completes).

### Localization

- Add message keys to both `messages/en.json` and `messages/de.json`.

## 5. Left to the builder

- Exact Lucide icon choices (`Folder`, `HardDrive`, `Music`, etc.), spacing, and CSS tokens.
- Exact wording of German and English message keys.
- Breadcrumb overflow behavior on narrow phone screens (horizontal scroll vs. ellipsis).
- Whether `TrackMenu` uses a separate artist lookup for library-linked folder files (reuse the
  existing `library.getTrackArtists` effect).
