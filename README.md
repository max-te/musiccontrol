# MusicControl

Touch-friendly, music-focused web interface for Kodi (LibreELEC 12 / Kodi 21), installed as a Kodi
webinterface addon. Design: `docs/superpowers/specs/`.

<p>
  <img src="docs/screenshots/albums.png" alt="Album grid with sort toggle, A–Z scrubber and mini-player" width="280">
  <img src="docs/screenshots/now-playing.png" alt="Now Playing sheet with seek bar, transport and volume controls" width="280">
</p>

<p>
  <img src="docs/screenshots/albums.png" alt="Album grid with sort toggle, A–Z scrubber and mini-player" width="280">
  <img src="docs/screenshots/album.png" alt="Album page with play, shuffle and track list" width="280">
</p>

## Development

Requirements: [mise](https://mise.jdx.dev), Docker with compose, ffmpeg.

```sh
mise install                 # node + pnpm + uv
pnpm install
mise run sample:generate     # messy sample MP3 library → tools/sample-library/out
mise run kodi:up sample      # Kodi 21 in Docker on :8080 / :9090
mise run kodi:scan           # scan library (and enable the addon if dist/ is built)
mise run dev                 # Vite dev server, proxies to Kodi
```

Use your own music for manual checks (read-only mount, separate Kodi database):

```sh
mise run kodi:down
mise run kodi:up personal    # MUSIC_DIR defaults to ~/Music
mise run kodi:scan
```

End-to-end tests (Playwright, WebKit, iPhone + iPad viewports) run against the dockerized Kodi
with the sample library (`mise run kodi:up sample && mise run kodi:scan` first):

```sh
mise run test:e2e          # native WebKit (needs WebKit's system libraries)
mise run test:e2e:docker   # WebKit in the official Playwright container
```

On Arch Linux native WebKit does not launch (its build needs ICU 74), so use
`mise run test:e2e:docker` there. It mounts the host docker CLI, compose plugin and socket
(rootless Docker is detected) so the connection test can stop/start Kodi.

Other tasks: `mise run test`, `mise run test:e2e`, `mise run check`, `mise run lint`,
`mise run build`, `mise run package`, `mise run kodi:logs`, `mise run kodi:down`.

The built app is also served by the dockerized Kodi at
http://localhost:8080/addons/webinterface.musiccontrol/ after `mise run build && mise run kodi:scan`.

### Testing on a real box

Install the zip from `mise run package` once. After that, `mise run deploy` builds and copies
`dist/` over the installed addon via ssh (LibreELEC/CoreELEC, `/storage/.kodi/addons/`); reload
the page to see the new build. The target is `KODI_SSH=root@<host>` in `.env`, or pass it:
`mise run deploy root@<host>`. Changes to `addon.xml` only take effect after a Kodi restart.

Deployment to the real Pi: see `docs/deploy.md`.
