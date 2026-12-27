# Deploying MusicControl to the LibreELEC Pi

## Build

```sh
pnpm run package    # → webinterface.musiccontrol-<version>.zip
```

## Install via Kodi add-on repository (recommended)

Once the GitHub repository (`github.com/max-te/musiccontrol`) has GitHub Pages set to **Source:
GitHub Actions** and at least one `v*` tag has been pushed, the workflow in
`.github/workflows/release.yml` publishes both a GitHub Release and the Kodi repository at
`https://max-te.github.io/musiccontrol/`.

1. In Kodi: Settings → File manager → Add source → `https://max-te.github.io/musiccontrol/` (name it
   `MusicControl`).
2. Settings → Add-ons → Install from zip file → `MusicControl` → `repository.musiccontrol-1.0.0.zip`.
   (Alternatively, download `repository.musiccontrol-*.zip` from GitHub Releases and install it the
   same way.)
3. Settings → Add-ons → Install from repository → **MusicControl Repository** → Web interface →
   **MusicControl** → Install.
4. Continue at step 3 of the manual install below. Kodi checks for updates automatically after each
   new `v*` release.

To rebuild the GitHub Pages catalog manually from all published releases (for example after editing
a release or updating `repository/addon.xml`), run the **Release and Kodi Repository** workflow via
`workflow_dispatch` on GitHub.

## Install (first time, manual zip)

1. Copy the zip to the Pi, for example via the Samba share `\\<pi>\Downloads`, or
   `scp webinterface.musiccontrol-*.zip root@<pi>:/storage/downloads/`.
2. On the TV: Settings → Add-ons → Install from zip file → Home folder → downloads → select the zip.
   (If asked, allow "Unknown sources" under Settings → System → Add-ons.)
3. Settings → Services → Control:
   - "Allow remote control via HTTP": on, port 8080 (set a username/password if wanted)
   - "Web interface": select **MusicControl**
   - "Allow remote control from applications on this system": on
   - "Allow remote control from applications on other systems": on (this enables WebSocket on port 9090)
4. On the iPhone/iPad, open `http://<pi>:8080/` in Safari → Share → "Add to Home Screen".
   Always open the app from that Home Screen icon: the add-on is served over plain HTTP, so Safari cannot
   mark the on-device library copy as persistent and may delete it after 7 days without use. Opened from
   the Home Screen, the copy is kept. If it is deleted anyway, the app only downloads the library again.

## Update

Install the new zip the same way (Install from zip file). Kodi replaces the old version.
Then reload the home-screen app (close and reopen it).

**Updating to 0.5.0 (saved playlists):** install the zip once, or restart Kodi after
`pnpm run deploy`. Version 0.5.0 changes `addon.xml` (it adds the playlist helper script), and Kodi
reads `addon.xml` only at startup. Until then the Playlisten page still lists the playlists, but the
helper does not run: opening a playlist ends in "Die Playlist konnte nicht geladen werden.", and
creating, adding, moving, removing, renaming or deleting shows the error toast "Playlist konnte nicht
gespeichert werden".

## Verification on the Pi (do this for the first install and after Kodi updates)

| Check                              | Expected                                          |
| ---------------------------------- | ------------------------------------------------- |
| Settings → Connection type         | "WebSocket (live)"                                |
| Album grid scrolls on iPad         | smooth, A–Z jumps correctly                       |
| Play an album from track 3         | starts at track 3                                 |
| Pause with the TV remote           | Now Playing updates within 1 s                    |
| Volume −/+/mute in Now Playing     | AVR volume changes via CEC                        |
| Background the app 5 min, reopen   | reconnects and shows current track without reload |
| Settings → Update library          | spinner until done; same when started from the TV |
| Launch from the home-screen icon (iPhone and iPad) | opens standalone, without Safari chrome |
| Settings → Clean library           | asks for confirmation and finishes, also when started from the TV |
| Swipe up on the mini-player        | opens Now Playing                                 |
| A–Z scrubber on an iPhone in landscape | usable, letters reachable and jump correctly   |
| iPad in landscape                  | sidebar and player bar; the queue opens beside or over the page and reorders by touch |
| Tap the album name in Now Playing  | opens that album                                  |
| Swipe down on the grabber          | closes Now Playing                                |
| Kodi menu path in the install steps | matches the actual menu on the Pi                 |

**If volume does not reach the AVR:** change `DEFAULT_VOLUME_MODE` in
`src/lib/playback/volume-mode.ts` to `'action'`, rebuild, reinstall, and check again.

## Verification log

| Date | Version | Kodi | Result / notes |
| ---- | ------- | ---- | -------------- |
