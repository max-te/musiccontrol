# MusicControl

Touch-friendly, music-focused web interface for Kodi (LibreELEC 12 / Kodi 21), installed as a Kodi
webinterface addon. Design: `docs/superpowers/specs/`.

<p>
  <img src="docs/screenshots/desktop.png" alt="Library page in a wide window with sidebar, docked queue and player bar" width="564">
</p>
<p>
  <img src="docs/screenshots/albums.png" alt="Album grid with sort toggle, A–Z scrubber and mini-player" width="280">
  <img src="docs/screenshots/now-playing.png" alt="Now Playing sheet with seek bar, transport and volume controls" width="280">
</p>

## Development

Requirements: [pnpm](https://pnpm.io), Docker with compose, ffmpeg.

```sh
pnpm install                 # node + uv + prek + dependencies, registers git hook
pnpm run sample:generate     # messy sample MP3 library → tools/sample-library/out
pnpm run kodi:up sample      # Kodi 21 in Docker on :8080 / :9090
pnpm run kodi:scan           # scan library (and enable the addon if dist/ is built)
pnpm run dev                 # Vite dev server, proxies to Kodi
```

Use your own music for manual checks (read-only mount, separate Kodi database):

```sh
pnpm run kodi:down
pnpm run kodi:up personal    # MUSIC_DIR defaults to ~/Music
pnpm run kodi:scan
```

End-to-end tests (Playwright, WebKit, iPhone, iPad and desktop viewports) run against the
dockerized Kodi with the sample library (`pnpm run kodi:up sample && pnpm run kodi:scan` first):

```sh
pnpm run test:e2e          # native WebKit (needs WebKit's system libraries)
pnpm run test:e2e:docker   # WebKit in the official Playwright container
```

On Arch Linux native WebKit does not launch (its build needs ICU 74), so use
`pnpm run test:e2e:docker` there. It mounts the host docker CLI, compose plugin and socket
(rootless Docker is detected) so the connection test can stop/start Kodi.

Other scripts: `pnpm test`, `pnpm run test:e2e`, `pnpm run check`, `pnpm run lint`,
`pnpm run build`, `pnpm run package`, `pnpm run kodi:logs`, `pnpm run kodi:down`.

The built app is also served by the dockerized Kodi at
http://localhost:8080/addons/webinterface.musiccontrol/ after `pnpm run build && pnpm run kodi:scan`.

### Testing on a real box

Install the zip from `pnpm run package` once. After that, `pnpm run deploy` builds and copies
`dist/` over the installed addon via ssh (LibreELEC/CoreELEC, `/storage/.kodi/addons/`); reload
the page to see the new build. The target is `KODI_SSH=root@<host>` in `.env`, or pass it:
`pnpm run deploy root@<host>`. Changes to `addon.xml` only take effect after a Kodi restart.

Installation and deployment: see `docs/deploy.md`.
