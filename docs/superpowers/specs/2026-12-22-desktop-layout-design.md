# MusicControl — Desktop Layout Design

Date: 2026-12-22
Status: Approved in conversation; the points marked "builder's call" were added while writing
Builds on: [Foundation design](2026-11-28-foundation-design.md), [Queue design](2026-11-29-queue-design.md),
[Home shelves design](2026-12-15-home-shelves-design.md)

## 1. Context and goals

Every window width shows the phone layout today: one column, a tab bar and a mini player across the bottom.
The queue and most playback controls are hidden behind the full-screen Now Playing sheet. On a desktop
browser or an iPad in landscape, most of the width is unused.

A wide window gets a sidebar, a docked queue and a complete player bar. The model was a screenshot of a
desktop music player with these three parts. The aim is to browse and steer the queue at the same time,
without opening and closing Now Playing.

The foundation design gave landscape no separate layout. This design reverses that for wide windows.

### Goals

- Sidebar with all sections and the saved playlists.
- Queue visible beside the page, with the same actions as in Now Playing.
- Player bar with seek, transport, shuffle, repeat and volume.
- The same layout for a desktop browser and an iPad in landscape, chosen by window size alone.

### Non-goals

- Favourites, radio and "Made for you" from the model. The app has no data for them.
- Covers or song counts for playlists in the sidebar. Kodi delivers playlist names only.
- Serif headings, keyboard shortcuts, resizable columns.

### Anti-goals

- Any change on phones, in portrait or landscape.
- A control that needs hovering or a mouse. An iPad has neither.

## 2. Approaches

| Approach | Trade-off | Outcome |
|---|---|---|
| A. One app; the shell picks its bars by window size, the pages stay the same | Pages keep working unchanged; the shell has two variants | Chosen |
| B. Render both variants and hide one with CSS | No size check in code; phones would load playlists and poll the queue for hidden panels | Rejected |
| C. Three columns that scroll separately | Closest to the model; scroll memory, drag-reorder and the A–Z scrubber rely on window scrolling and would need rework | Rejected |

## 3. Design

### 3.1 Window sizes

| Window | Navigation | Player | Queue |
|---|---|---|---|
| Narrower than 900 px, or lower than 500 px | Tab bar (unchanged) | Mini player (unchanged) | In Now Playing (unchanged) |
| 900 to 1199 px wide | Sidebar | Player bar | Drawer over the page |
| 1200 px and wider | Sidebar | Player bar | Docked column |

The height limit is a builder's call. Large iPhones are wider than 900 px in landscape but at most about
440 px high, and phones must keep their layout.

```
+------------+------------------------------+-------------+
| Library    | Library                      | Queue  [c][x]
| Search     | Recently played      See all | Now playing |
| Albums     | [   ] [   ] [   ] [   ]      |  Daybreak   |
| Artists    |                              | Next up     |
| Playlists +| Recently added       See all |  Blue Tide  |
|  Focus     | [   ] [   ] [   ] [   ]      |  Bloom      |
| Settings   |                              |  Marigold   |
+------------+------------------------------+-------------+
| [] Title      shuffle |<  ( > )  >| repeat   queue  vol |
|    Artist     0:35 ------o------------ 3:51             |
+---------------------------------------------------------+
```

The page scrolls in the window as before. Sidebar, queue and player bar are fixed.

### 3.2 Sidebar

- Links: Library, Search, Albums, Artists, Playlists, the saved playlists, Settings. Settings stays at the
  bottom; the rest scrolls when it does not fit.
- One link is marked as current. An album page marks Albums, an artist page Artists, a genre page Search, a
  "See all" page Library, a playlist page that playlist.
- A "+" beside Playlists opens the existing dialog for a new playlist.
- Without a live connection (HTTP mode), the "+" and the saved playlists are hidden. The Playlists link
  stays, because its page explains the reason.
- If the playlists fail to load, a muted line says so. The Playlists page offers the retry.

### 3.3 Player bar

- Left: cover, title, artist. A click opens Now Playing. Centre: shuffle, previous, play/pause, next, repeat,
  and below them elapsed time, seek slider and total duration. Right: stop (with the existing confirmation), queue button, mute and volume.
- Volume follows the existing setting (slider or down/up buttons).
- The bar shows only while something is loaded, like the mini player.

### 3.4 Queue

- Heading "Queue", a clear button (with the existing confirmation) and a close button. The list has the
  headings "Now playing" and "Next up". Jump, reorder, remove, clear, the loading state and the error state
  work as in Now Playing.
- **Docked:** open by default. Closing it widens the page. The choice is stored per device.
- **Drawer:** closed by default, not stored. The page behind it stays usable. The queue button, the close
  button and Escape (with focus in the drawer) close it. It closes when playback ends.
- With nothing loaded, the docked column stays and says that nothing is playing, so that the page does not
  change its width when playback starts or ends (builder's call).

### 3.5 Pages

- Library: the three section tiles are hidden, because the sidebar has these links.
- Album covers in the shelves grow from 120 to 168 px. In the album grids the minimum grows from 130 to
  144 px (builder's call), which keeps three columns at the narrowest docked width.
- Page margins grow from 16 to 32 px.
- With a mouse, shelf rows show a thin scrollbar, because a mouse cannot swipe them (builder's call).

### 3.6 Colour

- The blurred cover of the current song tints the whole window. Sidebar and docked queue are transparent
  over it. The player bar and the drawer are nearly opaque, because the page is behind them.
- The scrim over the tint is at least 86 % of the background colour. Muted and accent text then keep a
  contrast of 4.5:1 even over a white cover.
- Album pages keep the tint of their own cover in the header.

## 4. Behaviour to keep

- Going back restores the scroll position. The A–Z scrubber jumps correctly and is not covered by the queue.
- An open Now Playing sheet survives a change of the window size.
- The cover animation between a grid and an album page passes below the bars.
- All targets are at least 48 px, and all bars respect the safe-area insets.

## 5. Risks

- **More queue traffic.** The docked queue follows Kodi's playlist all the time. In HTTP mode this is one
  request every 3 s. Accepted.
- **Narrowest docked width.** At 1200 px the page keeps 600 px between the columns, enough for three covers
  in a row.

## 6. Tests

- Component tests for sidebar, player bar and queue panel, in the style of the existing ones.
- The existing Now Playing tests pass unchanged, because the new parts share its controls.
- End-to-end in a new `desktop` project (1440 × 900): bars, queue, scroll memory, no horizontal overflow; and
  at 1100 px, phone landscape and phone portrait sizes for the switch between the layouts.
- The `iphone` and `ipad` projects pass unchanged.
