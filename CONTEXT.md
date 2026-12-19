# MusicControl domain glossary

Terms used in code, specs and reviews. Keep each entry short; link to the spec that defines it.

## Saved playlists

Playlist helper
: The Python script in `addon/playlists.py` that reads and writes saved playlists on the Kodi
machine. The app runs it through `Addons.ExecuteAddon`; it replies by broadcast notification, so
playlists need the WebSocket transport. See `docs/superpowers/specs/2026-12-14-playlists-design.md`.

Playlist editor
: The module that owns one open playlist on its page: the shown entries, optimistic edits and
settled reads. One editor serves one playlist name; a rename opens a new page and a new editor.

Optimistic edit
: A move or removal that the page shows at once, before the playlist helper has saved it. A failed
edit is followed by a reload, so the page shows what Kodi stored.

Settled read
: A playlist read whose result may replace the shown entries: no edit came after it started and no
save is pending. A read that overlaps an edit is dropped and repeated.

Edit failure
: The named outcome of a failed playlist edit: `too_large`, `name_taken`, `gone` or `failed`. The
UI turns it into text; nothing outside `src/lib/playlists` reads helper error codes.

Protocol case
: A checked-in example of one helper request, with the playlists before, the messages sent and the
playlists after. The helper's tests and FakeHelper's tests run every case.

## Live resources

Live resource
: Library data that decides itself when to read: on its refresh triggers, when a page watches it, and
when the connection returns while the page is visible. Routes only watch it and show `value`,
`error` and `loading`. This "live" is not the live library source (`library.source === 'live'`),
which reads Kodi directly instead of the mirror.

Refresh trigger
: An event that marks a live resource stale, such as a finished library scan, a reconnect or a
playlist broadcast. A stale resource reads when it is watched and the page is visible and connected.
