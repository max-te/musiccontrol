---
'musiccontrol': minor
---

Show why files in the folder browser are missing from Kodi's music library.

- Explain folder-level reasons automatically without reading every audio file: files outside your configured music sources, folders excluded in Kodi's `advancedsettings.xml`, folders containing a `.nomedia` file, and folders that have not been added to Kodi's music library.
- Read audio tags for MP3, FLAC, M4A/MP4, and Ogg Vorbis/Opus files through Kodi (over WebSocket connections) to spot missing titles, missing tags, truncated headers, unreadable files, and unsupported formats.
- Display a unified status banner on folders with unscanned files showing live progress, a summary of tag issues, and a button to check or re-check tags (starting automatically for up to 25 files).
- Add **Tag details** to track menus (for both scanned and unscanned tracks) to inspect tag formats, parsed fields, embedded artwork, and present tag keys.
