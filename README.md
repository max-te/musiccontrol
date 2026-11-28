# MusicControl

Touch-friendly, music-focused web interface for Kodi (LibreELEC 12 / Kodi 21), installed as a Kodi
webinterface addon. Design: `docs/superpowers/specs/`.

## Development

Requirements: [mise](https://mise.jdx.dev), Docker with compose, ffmpeg.

```sh
mise install                 # node + uv
npm install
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

Other tasks: `mise run test`, `mise run test:e2e`, `mise run check`, `mise run lint`,
`mise run build`, `mise run package`, `mise run kodi:logs`, `mise run kodi:down`.

The built app is also served by the dockerized Kodi at
http://localhost:8080/addons/webinterface.musiccontrol/ after `mise run build && mise run kodi:scan`.

Deployment to the real Pi: see `docs/deploy.md`.
