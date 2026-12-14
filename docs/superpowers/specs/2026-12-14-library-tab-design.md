# MusicControl — Library Tab Design

Date: 2026-12-14
Status: Draft
Builds on: [Browsing breadth design](2026-11-29-browsing-breadth-design.md),
[Saved playlists design](2026-12-14-playlists-design.md)

## 1. Context and goals

The tab bar has five tabs: Alben, Interpreten, Playlisten, Suche, Einstellungen. Saved playlists added
the fifth. The bar now becomes Mediathek (Library), Suche and Einstellungen. Albums, Artists and
Playlists move one level down, under a Library page.

The reason is assumed and was not contested: five tabs are crowded on a phone, and the three library
views belong together.

### Goals

- Three tabs: Mediathek, Suche, Einstellungen.
- A Library page that leads to Alben, Interpreten and Playlisten.
- The app opens on the Library page.

### Non-goals

- New content on the Library page, such as recently played or recently added items.
- Changes to the album, artist, playlist, genre or search pages beyond a back arrow.

### Anti-goals

- Broken links. Existing `#/albums`, `#/artists` and `#/playlists` URLs, bookmarks and home-screen
  starts keep working.
- Losing Back or the per-entry scroll memory when moving between Library and a section.

## 2. Approaches

| Approach | Trade-off | Outcome |
|---|---|---|
| A. Segmented switcher (Alben, Interpreten, Playlisten) at the top of each section | One tap between sections, costs one row of height | Rejected |
| B. Library page that lists the three sections, each opened by drilling in | Tidier, costs one extra tap per switch | Chosen by the developer |

## 3. Design

| Topic | Decision |
|---|---|
| Tab bar | Mediathek (Lucide `Library` icon; "Library" in English), Suche, Einstellungen. `TabBar.svelte` is unchanged; only the tab list in `App.svelte` changes. |
| Library tab active | On `library`, `albums`, `album`, `artists`, `artist`, `playlists` and `playlist`. |
| Library tab target | Always `#/library`, also when tapped from inside a section. |
| Library page | Route `#/library`. A title and three rows (Alben, Interpreten, Playlisten), each with the section's current tab icon and a chevron. Same row style as the playlist list. |
| Sections | URLs, headers, sort toggle, party button, New button and alphabet scrubber unchanged. Each gains a back arrow before its title, like the playlist page: `history.back()` when there is history, else navigate to `#/library`. |
| Launch | `#/`, an empty hash, and every hash `parseHash` does not recognise open the Library page. Today they open Albums. The router's initial route changes to match. |
| Offline | Unchanged. The offline card replaces every page except Settings, including the Library page. |

### Tests

- Router unit tests: `#/library` round-trips through `parseHash` and `hrefFor`. The fallback for an
  empty or unknown hash is `library`.
- `TabBar.test.ts` stays as it is.
- End-to-end tests that open `/` and expect the album grid start at `#/albums` instead. Tests that tap
  the Playlisten tab go through Mediathek, then Playlisten. The tab count in `browse.spec.ts` drops from
  five to three.
- A new end-to-end test: the app opens on the Library page, each row leads to its section, and the back
  arrow returns to Library.

## 4. Left to the builder

- The Library page's title text and heading level, and whether the rows reuse `MediaRow` or the
  playlist list's row markup.
- The wording of new message keys in `messages/en.json` and `messages/de.json`.
