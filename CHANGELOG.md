# Changelog

## 1.1.0

### Minor Changes

- b914674: Add folder browsing (`#/folders`) to navigate Kodi's music sources directly, independently of the scanned music library.

  - Show raw folder and file names (decoding HTTP/WebDAV names and unwrapping Kodi archive URIs such as `zip://` with a distinct archive icon) and mark files that are not in the library.
  - Play and queue scanned and unscanned files directly by folder or individually.
  - Add **Go to folder** in track action menus across albums, artists, search results, playlists, and the queue.

- 3415526: Show when Kodi's music library was last changed under **Library** in Settings.
- 9cd8d17: Show why files in the folder browser are missing from Kodi's music library.

  - Explain folder-level reasons automatically without reading every audio file: files outside your configured music sources, folders excluded in Kodi's `advancedsettings.xml`, folders containing a `.nomedia` file, and folders that have not been added to Kodi's music library.
  - Read audio tags for MP3, FLAC, M4A/MP4, and Ogg Vorbis/Opus files through Kodi (over WebSocket connections) to spot missing titles, missing tags, truncated headers, unreadable files, and unsupported formats.
  - Display a unified status banner on folders with unscanned files showing live progress, a summary of tag issues, and a button to check or re-check tags (starting automatically for up to 25 files).
  - Add **Tag details** to track menus (for both scanned and unscanned tracks) to inspect tag formats, parsed fields, embedded artwork, and present tag keys.
