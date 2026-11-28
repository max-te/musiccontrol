# MusicControl Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Kodi webinterface addon (Svelte 5 SPA) with a touch-friendly music UI. Browse the album grid, open an album, play it, control playback in Now Playing, and trigger library scan/clean from Settings. All of it is backed by a robust JSON-RPC connection layer and a local dockerized Kodi 21 for development.

**Architecture:** Static SPA served by Kodi's webserver. It talks to Kodi over JSON-RPC (WebSocket with notifications on port 9090, HTTP fallback on `/jsonrpc`). Layers: `kodi/rpc` (transport + client) → `kodi/api` (typed methods) → `library` / `playback` / `player` / `library/maintenance` (domain + state) → `routes` / `ui` (Svelte). The UI never imports `kodi/*`; that is enforced by ESLint. Library data goes through a `LibraryRepository` interface so a later IndexedDB mirror can replace the live implementation.

**Tech Stack:** Svelte 5 (runes), TypeScript (strict), Vite, Paraglide JS 2 (i18n), @lucide/svelte (icons), Vitest + jsdom + @testing-library/svelte, Playwright (WebKit), Docker (Debian trixie, Kodi 21), Python via uv (sample library + icon generators), mise (tool versions + tasks), fflate (zip packaging).

**Spec:** `docs/superpowers/specs/2026-11-28-foundation-design.md`

## Global Constraints

- Target: LibreELEC 12 / **Kodi 21 "Omega", JSON-RPC v13**. The dev Kodi must also be 21.x.
- Addon id: `webinterface.musiccontrol`. Zip name: `webinterface.musiccontrol-<version>.zip`, with the version taken from `package.json`.
- Hash routing only (`#/albums`, `#/album/<id>`, `#/settings`). Vite `base: './'`.
- `src/routes/**` and `src/ui/**` must never import from `src/lib/kodi/**`. `src/ui/**` imports only `src/lib/i18n` and other `src/ui` files, never other `lib` modules.
- IDs are opaque strings. Kodi IDs are encoded as `k:<number>`. Only `src/lib/library/ids.ts` parses them.
- Playback is always built from track lists (`Playlist.Clear` → `Playlist.Add` songids → `Player.Open`), never from Kodi album IDs.
- All artwork URLs come from `src/lib/artwork`.
- RPC timeout: 8 s. Reconnect backoff: 0.5 s doubling to a 10 s max. `offline` after 30 s without a connection. HTTP-mode WebSocket upgrade retry every 30 s. HTTP polling every 2 s while visible. Periodic player resync every 15 s.
- UI: dark theme only, touch targets ≥ 48 px, safe-area insets respected, system font stack.
- Locales: `de` (base/default), `en`. All user-facing strings come from `messages/*.json`.
- No service worker.
- TDD for everything in `src/lib/`. Write the failing test first, watch it fail, then implement.
- Before writing HTML/CSS/client JS in UI tasks (15–22), invoke the `modern-web-guidance:modern-web-guidance` skill to check current best practice for the pattern at hand (bottom sheets, range inputs, safe areas, etc.).
- Every commit message ends with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The commit commands below use a second `-m` for this.
- Shell: the user's shell is zsh. When storing commands in variables, use arrays.

## File Structure

```
mise.toml                         tool versions + tasks
package.json, package-lock.json
vite.config.ts                    Svelte, Paraglide, proxy, Vitest config
svelte.config.js, tsconfig.json, tsconfig.node.json
eslint.config.js, .prettierrc, .prettierignore, .gitignore
index.html
project.inlang/settings.json      Paraglide project
messages/de.json, messages/en.json
public/manifest.webmanifest, public/icons/*.png
addon/addon.xml.template, addon/icon.png
docker/kodi/Dockerfile, docker/kodi/entrypoint.sh, docker/kodi/userdata/{guisettings,sources}.xml
docker-compose.yml
scripts/kodi-rpc.mjs              node helpers for talking to Kodi from scripts
scripts/kodi-scan.mjs             enable addon + scan library + wait
scripts/record-fixtures.mjs       record Kodi responses into tests/fixtures/kodi
scripts/addon-xml.mjs             renderAddonXml() (pure, tested)
scripts/write-addon-xml.mjs       post-build: dist/addon.xml + dist/icon.png
scripts/package.mjs               zip dist/ into the addon zip
tools/sample-library/{library.yaml,generate.py}
tools/icons/generate.py
docs/deploy.md, README.md
src/
  main.ts, App.svelte, vite-env.d.ts
  app/services.ts                 composition root (only place wiring kodi/* to the rest)
  app/context.ts                  Svelte context for Services
  lib/kodi/rpc/{types,errors,client,websocket-transport,http-transport}.ts
  lib/kodi/api/{types,api}.ts
  lib/connection/{endpoints,settings,probe}.ts, connection.svelte.ts
  lib/artwork/artwork.ts
  lib/library/{ids,types,sort,mappers,repository,kodi-live-repository}.ts
  lib/library/album-list.svelte.ts, maintenance.svelte.ts
  lib/playback/{playback-service,volume-mode}.ts
  lib/player/{position,now-playing}.ts, player-store.svelte.ts
  lib/i18n/index.ts
  lib/router/router.svelte.ts
  ui/tokens.css, ui/format.ts, ui/toasts.svelte.ts
  ui/{IconButton,Slider,Sheet,ToastHost,ConnectionBanner,OfflineCard,TabBar,Cover,AlbumTile,TrackRow,AlphabetScrubber,MiniPlayer}.svelte
  routes/{Albums,Album,NowPlaying,Settings}.svelte
  routes/{albums-grid,album-view,settings-form}.ts
tests/
  setup.ts
  helpers/{fake-transport,fake-rpc}.ts
  unit/**, component/**, e2e/**, fixtures/kodi/*.json
```

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`, `mise.toml`, `.gitignore`, `.prettierrc`, `.prettierignore`, `tsconfig.json`, `tsconfig.node.json`, `svelte.config.js`, `vite.config.ts`, `eslint.config.js`, `index.html`, `src/main.ts`, `src/App.svelte`, `src/vite-env.d.ts`, `tests/setup.ts`
- Test: `tests/unit/smoke.test.ts`

**Interfaces:**
- Produces: `npm test`, `npm run check`, `npm run lint`, `npm run build` scripts and the mise tasks `dev`, `test`, `check`, `lint`, `build`. Later tasks add mise tasks to `mise.toml`. `tests/setup.ts` is extended in Task 13 and Task 16.

- [ ] **Step 1: Create the config files**

`package.json`:
```json
{
  "name": "musiccontrol",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "check": "svelte-check --tsconfig ./tsconfig.json && tsc -p tsconfig.node.json",
    "lint": "eslint . && prettier --check ."
  }
}
```

`mise.toml`:
```toml
[tools]
node = "26"
uv = "latest"

[tasks.dev]
description = "Vite dev server; proxies Kodi at KODI_URL (default http://localhost:8080)"
run = "npm run dev"

[tasks.test]
description = "Unit + component tests"
run = "npm test"

[tasks.check]
description = "svelte-check + TypeScript"
run = "npm run check"

[tasks.lint]
description = "ESLint + Prettier"
run = "npm run lint"

[tasks.build]
description = "Production build into dist/"
run = "npm run build"
```

`.gitignore`:
```
node_modules/
dist/
src/paraglide/
tools/sample-library/out/
*.zip
playwright-report/
test-results/
.env
```

`.prettierrc`:
```json
{
  "singleQuote": true,
  "printWidth": 100,
  "plugins": ["prettier-plugin-svelte"],
  "overrides": [{ "files": "*.svelte", "options": { "parser": "svelte" } }]
}
```

`.prettierignore`:
```
dist/
src/paraglide/
tools/sample-library/out/
tests/fixtures/
docs/
package-lock.json
playwright-report/
test-results/
```

`tsconfig.json`:
```json
{
  "extends": "@tsconfig/svelte/tsconfig.json",
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "allowJs": true,
    "checkJs": false,
    "types": ["vite/client"]
  },
  "include": ["src/**/*", "tests/setup.ts", "tests/helpers/**/*", "tests/unit/**/*", "tests/component/**/*"]
}
```

`tsconfig.node.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "allowJs": true,
    "checkJs": true,
    "types": ["node"]
  },
  "include": ["vite.config.ts", "playwright.config.ts", "scripts/**/*.mjs", "tests/e2e/**/*.ts"]
}
```

`svelte.config.js`:
```js
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess(),
};
```

`vite.config.ts`:
```ts
/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig, loadEnv } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const kodiHttp = env.KODI_URL || 'http://localhost:8080';
  const kodiWs = env.KODI_WS_URL || 'ws://localhost:9090';
  // Kodi serves HTTP JSON-RPC on :8080/jsonrpc and WebSocket JSON-RPC on :9090/jsonrpc.
  // In dev both go through Vite so the app is always same-origin; the WS path is /kodi-ws.
  const proxy = {
    '/jsonrpc': { target: kodiHttp, changeOrigin: true },
    '/image': { target: kodiHttp, changeOrigin: true },
    '/kodi-ws': {
      target: kodiWs,
      ws: true,
      rewrite: (path: string) => path.replace(/^\/kodi-ws/, '/jsonrpc'),
    },
  };

  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [svelte(), svelteTesting()],
    server: { host: true, proxy },
    preview: { host: true, proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./tests/setup.ts'],
      include: ['tests/unit/**/*.test.ts', 'tests/component/**/*.test.ts'],
    },
  };
});
```

`eslint.config.js`:
```js
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import svelteConfig from './svelte.config.js';

export default defineConfig(
  globalIgnores([
    'dist/',
    'src/paraglide/',
    'tools/sample-library/out/',
    'playwright-report/',
    'test-results/',
  ]),
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: ['.svelte'],
        parser: ts.parser,
        svelteConfig,
      },
    },
  },
  {
    files: ['src/routes/**', 'src/ui/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/lib/kodi', '**/lib/kodi/**'],
              message:
                'UI code must not use the Kodi API directly. Use library, playback, player or connection.',
            },
          ],
        },
      ],
    },
  },
);
```

`src/vite-env.d.ts`:
```ts
/// <reference types="svelte" />
/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
```

`tests/setup.ts`:
```ts
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 2: Install dependencies**

Run:
```bash
mise install
npm install -D vite @sveltejs/vite-plugin-svelte svelte typescript svelte-check @tsconfig/svelte @types/node \
  vitest jsdom @testing-library/svelte @testing-library/jest-dom @testing-library/user-event \
  eslint @eslint/js typescript-eslint eslint-plugin-svelte globals prettier prettier-plugin-svelte
npm install @lucide/svelte
```
Expected: `package.json` now has `devDependencies` and `dependencies`, and `package-lock.json` exists.

- [ ] **Step 3: Write the failing smoke test**

`tests/unit/smoke.test.ts` (it is deleted again in Task 17, once `App.svelte` becomes the real shell):
```ts
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import App from '../../src/App.svelte';

describe('App scaffold', () => {
  it('renders the app name', () => {
    render(App);
    expect(screen.getByRole('heading', { name: 'MusicControl' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npx vitest run tests/unit/smoke.test.ts`
Expected: FAIL. Vite reports that it cannot resolve `../../src/App.svelte`.

- [ ] **Step 5: Create the app entry files**

`index.html`:
```html
<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Musik</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

`src/main.ts`:
```ts
import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');
if (!target) throw new Error('#app element missing');

export default mount(App, { target });
```

`src/App.svelte`:
```svelte
<h1>MusicControl</h1>
```

- [ ] **Step 6: Run all checks**

Run: `npx vitest run && npm run check && npm run lint && npm run build`
Expected: the test PASSes, svelte-check reports 0 errors, lint is clean (run `npx prettier --write .` first if Prettier complains about formatting of new files), and the build writes `dist/index.html` with relative asset paths (`./assets/...`).

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "chore: scaffold Svelte 5 + Vite + TypeScript project" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Sample library generator

**Files:**
- Create: `tools/sample-library/library.yaml`, `tools/sample-library/generate.py`
- Modify: `mise.toml` (add task `sample:generate`)

**Interfaces:**
- Produces: `mise run sample:generate` writes MP3s into `tools/sample-library/out/`. E2E tests (Task 23) rely on these exact album and track names: album **"Zwei Seiten"** by **Testband** (2 discs: disc 1 "Erster Titel", "Zweiter Titel", "Dritter Titel"; disc 2 "Vierter Titel", "Fünfter Titel"), album **"Arrival"** by **ABBA**. Every track is 60 s of silence.

- [ ] **Step 1: Write the library description**

`tools/sample-library/library.yaml`:
```yaml
# Deliberately messy sample library mirroring real-world tagging problems.
# Keys per album: title, albumartist?, compilation?, year?, genre?, cover? (default true),
# and either tracks: [...] or discs: [{tracks: [...]}, ...].
# Track keys: title, artist? (defaults to the album artist).
albums:
  # Properly tagged regular album
  - title: Arrival
    albumartist: ABBA
    year: 1976
    genre: Pop
    tracks:
      - title: Dancing Queen
      - title: Money, Money, Money
      - title: Knowing Me, Knowing You

  # Properly tagged compilation (album artist + compilation flag)
  - title: Kuschelrock 5
    albumartist: Various Artists
    compilation: true
    year: 1991
    genre: Pop
    tracks:
      - { title: Hotel California, artist: Eagles }
      - { title: Fernando, artist: ABBA }
      - { title: Wind of Change, artist: Scorpions }
      - { title: Nothing Compares 2 U, artist: "Sinéad O'Connor" }

  # Sampler WITHOUT album artist and WITHOUT compilation flag: Kodi splits it per artist.
  # Also uses the spelling variant "Abba".
  - title: Hits der 70er Vol. 2
    year: 1998
    genre: Pop
    tracks:
      - { title: Waterloo, artist: Abba }
      - { title: Hotel California, artist: Eagles }
      - { title: Daddy Cool, artist: Boney M. }
      - { title: Rivers of Babylon, artist: Boney M. }

  # Compilation whose title starts with a digit (sorts under '#')
  - title: 20 Jahre Bravo Hits
    albumartist: Various Artists
    compilation: true
    year: 2016
    tracks:
      - { title: Daddy Cool, artist: Boney M. }
      - { title: Dancing Queen, artist: ABBA }

  # Leading German article + umlaut in artist
  - title: Die Bestie in Menschengestalt
    albumartist: Die Ärzte
    year: 1993
    genre: Punk
    tracks:
      - title: Schrei nach Liebe
      - title: Friedenspanzer
      - title: Mach die Augen zu

  # Leading English article in artist
  - title: Abbey Road
    albumartist: The Beatles
    year: 1969
    genre: Rock
    tracks:
      - title: Come Together
      - title: Something
      - title: Here Comes the Sun

  # Title starting with an umlaut (sorts under 'U')
  - title: Über den Wolken
    albumartist: Reinhard Mey
    year: 1974
    genre: Liedermacher
    tracks:
      - title: Über den Wolken
      - title: Gute Nacht, Freunde

  # Multi-disc album (used by E2E tests)
  - title: Zwei Seiten
    albumartist: Testband
    year: 2001
    genre: Rock
    discs:
      - tracks:
          - title: Erster Titel
          - title: Zweiter Titel
          - title: Dritter Titel
      - tracks:
          - title: Vierter Titel
          - title: Fünfter Titel

  # Album without any artwork
  - title: Ohne Cover
    albumartist: Namenlos
    cover: false
    tracks:
      - title: Lied ohne Bild
      - title: Noch ein Lied
```

- [ ] **Step 2: Write the generator**

`tools/sample-library/generate.py`:
```python
# /// script
# requires-python = ">=3.12"
# dependencies = ["mutagen>=1.47", "pyyaml>=6.0", "pillow>=11.0"]
# ///
"""Generate a small, deliberately messy MP3 library for development and E2E tests.

Usage: uv run tools/sample-library/generate.py <library.yaml> <output-dir>
The output directory is deleted and recreated.
"""

from __future__ import annotations

import argparse
import colorsys
import hashlib
import io
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml
from mutagen.id3 import APIC, ID3, TALB, TCMP, TCON, TDRC, TIT2, TPE1, TPE2, TPOS, TRCK
from PIL import Image, ImageDraw

TRACK_SECONDS = 60


def silent_mp3(path: Path, seconds: int) -> None:
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
            "-t", str(seconds), "-codec:a", "libmp3lame", "-b:a", "32k",
            str(path),
        ],
        check=True,
    )


def cover_jpeg(title: str) -> bytes:
    digest = hashlib.sha1(title.encode("utf-8")).digest()
    r, g, b = (round(c * 255) for c in colorsys.hsv_to_rgb(digest[0] / 255, 0.55, 0.75))
    image = Image.new("RGB", (500, 500), (r, g, b))
    draw = ImageDraw.Draw(image)
    draw.multiline_text((32, 180), title.replace(" ", "\n", 2), fill=(255, 255, 255), font_size=56)
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=85)
    return buffer.getvalue()


def safe_name(value: str) -> str:
    return re.sub(r'[\\/:*?"<>|]', "_", value).strip()


def album_discs(album: dict) -> list[list[dict]]:
    if "discs" in album:
        return [disc["tracks"] for disc in album["discs"]]
    return [album["tracks"]]


def write_tags(
    path: Path,
    album: dict,
    track: dict,
    number: int,
    total: int,
    disc: int,
    disc_count: int,
    cover: bytes | None,
) -> None:
    album_artist = album.get("albumartist")
    tags = ID3()
    tags.add(TIT2(encoding=3, text=track["title"]))
    tags.add(TPE1(encoding=3, text=track.get("artist") or album_artist or ""))
    if album_artist:
        tags.add(TPE2(encoding=3, text=album_artist))
    tags.add(TALB(encoding=3, text=album["title"]))
    tags.add(TRCK(encoding=3, text=f"{number}/{total}"))
    if disc_count > 1:
        tags.add(TPOS(encoding=3, text=f"{disc}/{disc_count}"))
    if "year" in album:
        tags.add(TDRC(encoding=3, text=str(album["year"])))
    if "genre" in album:
        tags.add(TCON(encoding=3, text=album["genre"]))
    if album.get("compilation"):
        tags.add(TCMP(encoding=3, text="1"))
    if cover is not None:
        tags.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="Cover", data=cover))
    tags.save(path, v2_version=3)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()

    spec = yaml.safe_load(args.spec.read_text(encoding="utf-8"))
    if args.out.exists():
        shutil.rmtree(args.out)
    args.out.mkdir(parents=True)

    count = 0
    with tempfile.TemporaryDirectory() as tmp:
        template = Path(tmp) / "silence.mp3"
        silent_mp3(template, TRACK_SECONDS)
        for album in spec["albums"]:
            folder = args.out / safe_name(album["title"])
            folder.mkdir()
            cover = cover_jpeg(album["title"]) if album.get("cover", True) else None
            discs = album_discs(album)
            for disc_number, tracks in enumerate(discs, start=1):
                for number, track in enumerate(tracks, start=1):
                    prefix = f"{disc_number}-{number:02d}" if len(discs) > 1 else f"{number:02d}"
                    path = folder / f"{prefix} {safe_name(track['title'])}.mp3"
                    shutil.copyfile(template, path)
                    write_tags(path, album, track, number, len(tracks), disc_number, len(discs), cover)
                    count += 1

    print(f"Wrote {count} tracks in {len(spec['albums'])} albums to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

- [ ] **Step 3: Add the mise task**

Append to `mise.toml`:
```toml
[tasks."sample:generate"]
description = "Generate the messy sample MP3 library into tools/sample-library/out"
run = "uv run tools/sample-library/generate.py tools/sample-library/library.yaml tools/sample-library/out"
```

- [ ] **Step 4: Run and verify the output**

Run: `mise run sample:generate`
Expected: `Wrote 28 tracks in 9 albums to tools/sample-library/out`

Run:
```bash
uv run --with mutagen python -c "
from mutagen.id3 import ID3
for p in ['tools/sample-library/out/Zwei Seiten/2-01 Vierter Titel.mp3',
          'tools/sample-library/out/Hits der 70er Vol. 2/01 Waterloo.mp3',
          'tools/sample-library/out/Kuschelrock 5/02 Fernando.mp3']:
    t = ID3(p)
    print(p.split('/')[-1], '|', t.get('TPE1'), '|', t.get('TPE2'), '|', t.get('TPOS'), '|', t.get('TCMP'), '|', bool(t.getall('APIC')))
"
```
Expected:
```
2-01 Vierter Titel.mp3 | Testband | Testband | 2/2 | None | True
01 Waterloo.mp3 | Abba | None | None | None | True
02 Fernando.mp3 | ABBA | Various Artists | None | 1 | True
```

- [ ] **Step 5: Commit**

```bash
git add tools/sample-library mise.toml
git commit -m "feat(dev): generator for a deliberately messy sample MP3 library" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Dockerized Kodi 21 dev environment

**Files:**
- Create: `docker/kodi/Dockerfile`, `docker/kodi/entrypoint.sh`, `docker/kodi/userdata/guisettings.xml`, `docker/kodi/userdata/sources.xml`, `docker-compose.yml`, `scripts/kodi-rpc.mjs`, `scripts/kodi-scan.mjs`, `README.md`
- Modify: `mise.toml` (tasks `kodi:up`, `kodi:down`, `kodi:scan`, `kodi:logs`)

**Interfaces:**
- Produces: Kodi on `http://localhost:8080` (HTTP JSON-RPC + webserver, no auth) and `ws://localhost:9090/jsonrpc`. Two compose profiles, `sample` and `personal`, with separate userdata volumes. `scripts/kodi-rpc.mjs` exports `rpc(method, params)`, `waitForKodi(timeoutMs)`, `listen(method)`, and `withTimeout(promise, ms, what)`, used by later scripts and E2E setup. Built `dist/` is mounted as addon `webinterface.musiccontrol`.

- [ ] **Step 1: Write the Docker image**

`docker/kodi/Dockerfile`:
```dockerfile
# Kodi 21 (Omega) headless under Xvfb, for development only.
FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends kodi xvfb xauth libgl1-mesa-dri ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 1000 kodi \
 && mkdir -p /home/kodi/.kodi/addons /home/kodi/.kodi/userdata \
 && chown -R kodi:kodi /home/kodi/.kodi

COPY --chmod=0644 userdata/ /opt/kodi-seed/
COPY --chmod=0755 entrypoint.sh /usr/local/bin/entrypoint.sh

USER kodi
EXPOSE 8080 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=30s --retries=30 \
  CMD curl -sf -H 'Content-Type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"JSONRPC.Ping"}' http://localhost:8080/jsonrpc
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
```

`docker/kodi/entrypoint.sh`:
```sh
#!/bin/sh
# Seed userdata on first start (the volume is empty), then run Kodi in a virtual X server.
set -eu
mkdir -p "$HOME/.kodi/userdata"
for f in guisettings.xml sources.xml; do
  if [ ! -f "$HOME/.kodi/userdata/$f" ]; then
    cp "/opt/kodi-seed/$f" "$HOME/.kodi/userdata/$f"
  fi
done
exec xvfb-run -a -s "-screen 0 1280x720x24" kodi --standalone
```

`docker/kodi/userdata/guisettings.xml`:
```xml
<settings version="2">
    <setting id="services.webserver">true</setting>
    <setting id="services.webserverport">8080</setting>
    <setting id="services.webserverauthentication">false</setting>
    <setting id="services.esenabled">true</setting>
    <setting id="services.esallinterfaces">true</setting>
    <setting id="services.zeroconf">false</setting>
    <setting id="services.upnp">false</setting>
    <setting id="general.addonupdates">2</setting>
</settings>
```

`docker/kodi/userdata/sources.xml`:
```xml
<sources>
    <programs><default pathversion="1"></default></programs>
    <video><default pathversion="1"></default></video>
    <music>
        <default pathversion="1"></default>
        <source>
            <name>Musik</name>
            <path pathversion="1">/music/</path>
            <allowsharing>true</allowsharing>
        </source>
    </music>
    <pictures><default pathversion="1"></default></pictures>
    <files><default pathversion="1"></default></files>
    <games><default pathversion="1"></default></games>
</sources>
```

`docker-compose.yml`:
```yaml
# Two library profiles; run only one at a time (both bind 8080/9090).
#   sample:   generated messy library (deterministic, used by E2E tests)
#   personal: your own music, read-only (MUSIC_DIR, default ~/Music)
x-kodi: &kodi
  build: ./docker/kodi
  ports:
    - "8080:8080"
    - "9090:9090"
  shm_size: 256m

services:
  kodi-sample:
    <<: *kodi
    profiles: [sample]
    volumes:
      - kodi-sample-data:/home/kodi/.kodi
      - ./tools/sample-library/out:/music:ro
      - ./dist:/home/kodi/.kodi/addons/webinterface.musiccontrol:ro

  kodi-personal:
    <<: *kodi
    profiles: [personal]
    volumes:
      - kodi-personal-data:/home/kodi/.kodi
      - ${MUSIC_DIR:-${HOME}/Music}:/music:ro
      - ./dist:/home/kodi/.kodi/addons/webinterface.musiccontrol:ro

volumes:
  kodi-sample-data: {}
  kodi-personal-data: {}
```

- [ ] **Step 2: Write the Node helper scripts**

`scripts/kodi-rpc.mjs`:
```js
// Minimal helpers for talking to a Kodi instance from Node scripts (Node >= 22: global fetch + WebSocket).
const HTTP_URL = process.env.KODI_URL ?? 'http://localhost:8080';
const WS_URL = process.env.KODI_WS_URL ?? 'ws://localhost:9090/jsonrpc';
let nextId = 1;

/**
 * @param {string} method
 * @param {Record<string, unknown>} [params]
 * @returns {Promise<any>}
 */
export async function rpc(method, params = {}) {
  const response = await fetch(`${HTTP_URL}/jsonrpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}

/** @param {number} [timeoutMs] */
export async function waitForKodi(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await rpc('JSONRPC.Ping');
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        throw new Error(`Kodi not reachable at ${HTTP_URL}: ${/** @type {Error} */ (error).message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

/**
 * Open a WebSocket and resolve `received` with the data of the first notification named `method`.
 * @param {string} method
 * @returns {Promise<{ received: Promise<unknown>, close: () => void }>}
 */
export async function listen(method) {
  const ws = new WebSocket(WS_URL);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error(`WebSocket ${WS_URL} failed`)), {
      once: true,
    });
  });
  const received = new Promise((resolve) => {
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === method) resolve(message.params?.data ?? null);
    });
  });
  return { received, close: () => ws.close() };
}

/**
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} what
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms, what) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms waiting for ${what}`)), ms);
  });
  return /** @type {Promise<T>} */ (Promise.race([promise, timeout])).finally(() =>
    clearTimeout(timer),
  );
}
```

`scripts/kodi-scan.mjs`:
```js
// Enable our webinterface addon (if built) and run a full music library scan, waiting for it to finish.
import { listen, rpc, waitForKodi, withTimeout } from './kodi-rpc.mjs';

const ADDON_ID = 'webinterface.musiccontrol';

await waitForKodi();

try {
  await rpc('Addons.SetAddonEnabled', { addonid: ADDON_ID, enabled: true });
  console.log(`Enabled addon ${ADDON_ID}`);
} catch (error) {
  console.warn(
    `Addon ${ADDON_ID} not enabled (${/** @type {Error} */ (error).message}). Run "mise run build" first if you need it.`,
  );
}

const finished = await listen('AudioLibrary.OnScanFinished');
await rpc('AudioLibrary.Scan', { showdialogs: false });
console.log('Scanning music library …');
await withTimeout(finished.received, 10 * 60_000, 'AudioLibrary.OnScanFinished');
finished.close();

const { limits } = await rpc('AudioLibrary.GetAlbums', { limits: { start: 0, end: 1 } });
console.log(`Scan finished: ${limits.total} albums in library.`);
```

- [ ] **Step 3: Add the mise tasks**

Append to `mise.toml`:
```toml
[tasks."kodi:up"]
description = "Start dockerized Kodi 21 with the given library profile (sample | personal)"
usage = 'arg "[profile]" default="sample" help="sample or personal"'
run = "mkdir -p dist tools/sample-library/out && docker compose --profile ${usage_profile} up -d --build --wait"

[tasks."kodi:down"]
description = "Stop dockerized Kodi (both profiles)"
run = "docker compose --profile sample --profile personal down"

[tasks."kodi:scan"]
description = "Enable the addon and scan the music library, waiting for completion"
run = "node scripts/kodi-scan.mjs"

[tasks."kodi:logs"]
description = "Follow Kodi container logs"
run = "docker compose --profile sample --profile personal logs -f"
```

- [ ] **Step 4: Start Kodi and verify version, webserver and WebSocket**

Run: `mise run kodi:up sample`
Expected: the image builds, and compose reports `kodi-sample` as `Healthy`.

Run:
```bash
curl -s -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"Application.GetProperties","params":{"properties":["name","version"]}}' \
  http://localhost:8080/jsonrpc
```
Expected: `"name":"Kodi"` and `"major":21`. If the major version is not 21, stop. Debian trixie ships Kodi 21, so a different version means the base image changed. Pin `debian:trixie-20xxxxxx-slim` to a snapshot that has 21.x.

Run: `node -e "const ws=new WebSocket('ws://localhost:9090/jsonrpc');ws.onopen=()=>ws.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'JSONRPC.Version'}));ws.onmessage=e=>{console.log(e.data);ws.close()}"`
Expected: `{"id":1,"jsonrpc":"2.0","result":{"version":{"major":13,...}}}`. If the WebSocket is refused, check `docker compose --profile sample exec kodi-sample cat /home/kodi/.kodi/userdata/guisettings.xml | grep services.es` and fix the setting IDs in the seed file against the IDs Kodi wrote. Then `mise run kodi:down`, `docker volume rm musiccontrol_kodi-sample-data`, and start again.

- [ ] **Step 5: Record the webinterface addon.xml format from Kodi itself**

Run: `docker compose --profile sample exec kodi-sample cat /usr/share/kodi/addons/webinterface.default/addon.xml`
Expected: an `addon.xml` containing an `<import addon="xbmc.webinterface" .../>` requirement and an `<extension point="xbmc.gui.webinterface" .../>` element. **Write down the exact `import` version and the extension attributes** (`type`, `library`, `entry` if present). Task 22 uses them in `addon/addon.xml.template`. If they differ from the template in Task 22, the values seen here take precedence.

- [ ] **Step 6: Scan the sample library and verify**

Run: `mise run sample:generate && mise run kodi:scan`
Expected: `Scan finished: N albums in library.` with N ≥ 9. It is more than 9 because "Hits der 70er Vol. 2" is split per artist.

- [ ] **Step 7: Write the README**

`README.md`:
````markdown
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
````

- [ ] **Step 8: Commit**

```bash
git add docker docker-compose.yml scripts/kodi-rpc.mjs scripts/kodi-scan.mjs mise.toml README.md
git commit -m "feat(dev): dockerized Kodi 21 with sample and personal library profiles" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 4: JSON-RPC client core

**Files:**
- Create: `src/lib/kodi/rpc/types.ts`, `src/lib/kodi/rpc/errors.ts`, `src/lib/kodi/rpc/client.ts`, `tests/helpers/fake-transport.ts`
- Test: `tests/unit/kodi/rpc/client.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type TransportKind = 'websocket' | 'http';
  interface Transport {
    readonly kind: TransportKind;
    connect(): Promise<void>;
    send(payload: string): Promise<void>;   // rejects with TransportError on failure
    close(): void;                           // must NOT call onClose
    onMessage: ((data: string) => void) | null;
    onClose: ((error?: Error) => void) | null; // unexpected loss only
  }
  interface RpcCaller {
    call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
    on(method: string, handler: (data: unknown) => void): () => void;
  }
  class JsonRpcClient implements RpcCaller {
    constructor(options?: { timeoutMs?: number });   // default 8000
    readonly transportKind: TransportKind | null;
    attach(transport: Transport): void;
    detach(reason?: Error): void;   // rejects all pending calls
  }
  class KodiRpcError extends Error { method: string; code: number; data?: unknown }
  class RpcTimeoutError extends Error { method: string; timeoutMs: number }
  class TransportError extends Error {}
  ```
  The test helper `FakeTransport` (in `tests/helpers/fake-transport.ts`) is reused by Tasks 5 and 6.

- [ ] **Step 1: Write the types, errors and test helper**

`src/lib/kodi/rpc/types.ts`:
```ts
export type TransportKind = 'websocket' | 'http';

/**
 * A message pipe to Kodi. Responses AND notifications arrive through onMessage.
 * close() is an intentional shutdown and must not invoke onClose;
 * onClose signals an unexpected loss of the connection.
 */
export interface Transport {
  readonly kind: TransportKind;
  connect(): Promise<void>;
  send(payload: string): Promise<void>;
  close(): void;
  onMessage: ((data: string) => void) | null;
  onClose: ((error?: Error) => void) | null;
}

export interface RpcCaller {
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  on(method: string, handler: (data: unknown) => void): () => void;
}
```

`src/lib/kodi/rpc/errors.ts`:
```ts
export class KodiRpcError extends Error {
  readonly method: string;
  readonly code: number;
  readonly data?: unknown;

  constructor(method: string, code: number, message: string, data?: unknown) {
    super(`${method}: ${message} (${code})`);
    this.name = 'KodiRpcError';
    this.method = method;
    this.code = code;
    this.data = data;
  }
}

export class RpcTimeoutError extends Error {
  readonly method: string;
  readonly timeoutMs: number;

  constructor(method: string, timeoutMs: number) {
    super(`${method}: no response after ${timeoutMs} ms`);
    this.name = 'RpcTimeoutError';
    this.method = method;
    this.timeoutMs = timeoutMs;
  }
}

export class TransportError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TransportError';
  }
}
```

`tests/helpers/fake-transport.ts`:
```ts
import { TransportError } from '../../src/lib/kodi/rpc/errors';
import type { Transport, TransportKind } from '../../src/lib/kodi/rpc/types';

export type SentMessage = { jsonrpc: '2.0'; id: number; method: string; params?: unknown };

export class FakeTransport implements Transport {
  readonly kind: TransportKind;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;
  readonly sent: SentMessage[] = [];
  connectResult: 'ok' | Error = 'ok';
  failSend = false;
  closed = false;
  /** Return a result to auto-reply to a request, or undefined to leave it unanswered. */
  autoRespond: ((message: SentMessage) => unknown) | null = null;

  constructor(kind: TransportKind = 'websocket') {
    this.kind = kind;
  }

  async connect(): Promise<void> {
    if (this.connectResult !== 'ok') throw this.connectResult;
  }

  async send(payload: string): Promise<void> {
    if (this.failSend) throw new TransportError('fake send failure');
    const message = JSON.parse(payload) as SentMessage;
    this.sent.push(message);
    const result = this.autoRespond?.(message);
    if (result !== undefined) queueMicrotask(() => this.respond(message.id, result));
  }

  close(): void {
    this.closed = true;
  }

  lastSent(): SentMessage {
    const last = this.sent.at(-1);
    if (!last) throw new Error('nothing sent');
    return last;
  }

  respond(id: number, result: unknown): void {
    this.onMessage?.(JSON.stringify({ jsonrpc: '2.0', id, result }));
  }

  respondError(id: number, code: number, message: string): void {
    this.onMessage?.(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }));
  }

  notify(method: string, data: unknown): void {
    this.onMessage?.(JSON.stringify({ jsonrpc: '2.0', method, params: { data, sender: 'xbmc' } }));
  }

  raw(text: string): void {
    this.onMessage?.(text);
  }

  /** Simulate an unexpected connection loss. */
  drop(error: Error = new TransportError('fake drop')): void {
    this.onClose?.(error);
  }
}
```

- [ ] **Step 2: Write the failing tests**

`tests/unit/kodi/rpc/client.test.ts`:
```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JsonRpcClient } from '../../../../src/lib/kodi/rpc/client';
import {
  KodiRpcError,
  RpcTimeoutError,
  TransportError,
} from '../../../../src/lib/kodi/rpc/errors';
import { FakeTransport } from '../../../helpers/fake-transport';

describe('JsonRpcClient', () => {
  let transport: FakeTransport;
  let client: JsonRpcClient;

  beforeEach(() => {
    transport = new FakeTransport();
    client = new JsonRpcClient({ timeoutMs: 1000 });
    client.attach(transport);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a JSON-RPC 2.0 request and resolves with its result', async () => {
    const promise = client.call('JSONRPC.Ping');
    await Promise.resolve();
    expect(transport.lastSent()).toEqual({ jsonrpc: '2.0', id: 1, method: 'JSONRPC.Ping' });
    transport.respond(1, 'pong');
    await expect(promise).resolves.toBe('pong');
  });

  it('includes params when given', async () => {
    void client.call('Player.PlayPause', { playerid: 0 });
    await Promise.resolve();
    expect(transport.lastSent().params).toEqual({ playerid: 0 });
  });

  it('correlates out-of-order responses by id', async () => {
    const a = client.call('A');
    const b = client.call('B');
    await Promise.resolve();
    transport.respond(2, 'second');
    transport.respond(1, 'first');
    await expect(a).resolves.toBe('first');
    await expect(b).resolves.toBe('second');
  });

  it('rejects with KodiRpcError on an error response', async () => {
    const promise = client.call('AudioLibrary.GetAlbumDetails', { albumid: 999 });
    await Promise.resolve();
    transport.respondError(1, -32602, 'Invalid params.');
    await expect(promise).rejects.toBeInstanceOf(KodiRpcError);
    await expect(promise).rejects.toMatchObject({ code: -32602, method: 'AudioLibrary.GetAlbumDetails' });
  });

  it('rejects with RpcTimeoutError when no response arrives', async () => {
    vi.useFakeTimers();
    const promise = client.call('Slow.Method');
    const assertion = expect(promise).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it('ignores a late response after timeout', async () => {
    vi.useFakeTimers();
    const promise = client.call('Slow.Method');
    const assertion = expect(promise).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(() => transport.respond(1, 'late')).not.toThrow();
  });

  it('rejects immediately with TransportError when not attached', async () => {
    const detached = new JsonRpcClient();
    await expect(detached.call('JSONRPC.Ping')).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects with TransportError when sending fails', async () => {
    transport.failSend = true;
    await expect(client.call('JSONRPC.Ping')).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects all pending calls on detach', async () => {
    const promise = client.call('JSONRPC.Ping');
    client.detach();
    await expect(promise).rejects.toBeInstanceOf(TransportError);
    expect(client.transportKind).toBeNull();
  });

  it('reports the attached transport kind', () => {
    expect(client.transportKind).toBe('websocket');
  });

  it('dispatches notifications to subscribers with params.data', () => {
    const handler = vi.fn();
    client.on('Player.OnPause', handler);
    transport.notify('Player.OnPause', { player: { playerid: 0, speed: 0 } });
    expect(handler).toHaveBeenCalledWith({ player: { playerid: 0, speed: 0 } });
  });

  it('stops dispatching after unsubscribe', () => {
    const handler = vi.fn();
    const off = client.on('Player.OnPause', handler);
    off();
    transport.notify('Player.OnPause', {});
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps subscriptions across re-attach to a new transport', () => {
    const handler = vi.fn();
    client.on('Player.OnPlay', handler);
    const next = new FakeTransport();
    client.attach(next);
    next.notify('Player.OnPlay', { item: { id: 1, type: 'song' } });
    expect(handler).toHaveBeenCalledOnce();
  });

  it('isolates throwing handlers from other handlers', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    client.on('Player.OnStop', () => {
      throw new Error('boom');
    });
    client.on('Player.OnStop', good);
    transport.notify('Player.OnStop', { end: true });
    expect(good).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });

  it('ignores unparseable messages', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => transport.raw('not json')).not.toThrow();
    warn.mockRestore();
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/kodi/rpc/client.test.ts`
Expected: FAIL, because `src/lib/kodi/rpc/client` cannot be resolved.

- [ ] **Step 4: Implement the client**

`src/lib/kodi/rpc/client.ts`:
```ts
import { KodiRpcError, RpcTimeoutError, TransportError } from './errors';
import type { RpcCaller, Transport, TransportKind } from './types';

type Pending = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type Handler = (data: unknown) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export class JsonRpcClient implements RpcCaller {
  readonly #timeoutMs: number;
  #transport: Transport | null = null;
  #nextId = 1;
  readonly #pending = new Map<number, Pending>();
  readonly #handlers = new Map<string, Set<Handler>>();

  constructor(options: { timeoutMs?: number } = {}) {
    this.#timeoutMs = options.timeoutMs ?? 8000;
  }

  get transportKind(): TransportKind | null {
    return this.#transport?.kind ?? null;
  }

  attach(transport: Transport): void {
    this.detach(new TransportError('Transport replaced'));
    this.#transport = transport;
    transport.onMessage = (data) => this.#handleMessage(data);
  }

  detach(reason: Error = new TransportError('Disconnected')): void {
    if (this.#transport) {
      this.#transport.onMessage = null;
      this.#transport = null;
    }
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(reason);
    }
    this.#pending.clear();
  }

  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    const transport = this.#transport;
    if (!transport) return Promise.reject(new TransportError(`${method}: not connected`));

    const id = this.#nextId++;
    const request =
      params === undefined ? { jsonrpc: '2.0', id, method } : { jsonrpc: '2.0', id, method, params };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new RpcTimeoutError(method, this.#timeoutMs));
      }, this.#timeoutMs);
      this.#pending.set(id, { method, resolve: resolve as (value: unknown) => void, reject, timer });

      transport.send(JSON.stringify(request)).catch((cause: unknown) => {
        const pending = this.#pending.get(id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.#pending.delete(id);
        reject(
          cause instanceof TransportError
            ? cause
            : new TransportError(`${method}: send failed`, { cause }),
        );
      });
    });
  }

  on(method: string, handler: Handler): () => void {
    let set = this.#handlers.get(method);
    if (!set) {
      set = new Set();
      this.#handlers.set(method, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  #handleMessage(data: string): void {
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      console.warn('Kodi: ignoring unparseable message', data);
      return;
    }
    if (!isRecord(message)) return;

    if (typeof message.id === 'number') {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.#pending.delete(message.id);
      if (isRecord(message.error)) {
        const { code, message: text, data: errorData } = message.error;
        pending.reject(
          new KodiRpcError(
            pending.method,
            typeof code === 'number' ? code : 0,
            typeof text === 'string' ? text : 'Unknown error',
            errorData,
          ),
        );
      } else {
        pending.resolve(message.result);
      }
      return;
    }

    if (typeof message.method === 'string') {
      const params = isRecord(message.params) ? message.params : {};
      const payload = 'data' in params ? params.data : null;
      for (const handler of this.#handlers.get(message.method) ?? []) {
        try {
          handler(payload);
        } catch (error) {
          console.error(`Kodi: handler for ${message.method} failed`, error);
        }
      }
    }
  }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/kodi/rpc/client.test.ts`
Expected: PASS (15 tests).

- [ ] **Step 6: Commit**

```bash
git add src/lib/kodi/rpc tests/helpers/fake-transport.ts tests/unit/kodi/rpc/client.test.ts
git commit -m "feat(rpc): JSON-RPC client with correlation, timeouts and notifications" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: WebSocket and HTTP transports

**Files:**
- Create: `src/lib/kodi/rpc/websocket-transport.ts`, `src/lib/kodi/rpc/http-transport.ts`
- Test: `tests/unit/kodi/rpc/websocket-transport.test.ts`, `tests/unit/kodi/rpc/http-transport.test.ts`

**Interfaces:**
- Consumes: `Transport`, `TransportError` (Task 4).
- Produces:
  ```ts
  class WebSocketTransport implements Transport {
    constructor(url: string, options?: { connectTimeoutMs?: number /* 4000 */; WebSocketImpl?: typeof WebSocket });
  }
  class HttpTransport implements Transport {
    constructor(url: string, options?: { fetchImpl?: typeof fetch });
    // connect() = POST JSONRPC.Ping; send() = POST payload, response text → onMessage
    // a network failure after connect → onClose(TransportError)
  }
  ```

- [ ] **Step 1: Write the failing WebSocket tests**

`tests/unit/kodi/rpc/websocket-transport.test.ts`:
```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TransportError } from '../../../../src/lib/kodi/rpc/errors';
import { WebSocketTransport } from '../../../../src/lib/kodi/rpc/websocket-transport';

class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  closeCalls = 0;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closeCalls += 1;
  }
  // test controls
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail() {
    this.onerror?.();
    this.onclose?.({ code: 1006 });
  }
  serverClose(code = 1001) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

function make(timeout = 4000) {
  FakeWebSocket.instances = [];
  const transport = new WebSocketTransport('ws://kodi:9090/jsonrpc', {
    connectTimeoutMs: timeout,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
  });
  return transport;
}

describe('WebSocketTransport', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves connect() when the socket opens', async () => {
    const transport = make();
    const connecting = transport.connect();
    FakeWebSocket.instances[0]!.open();
    await expect(connecting).resolves.toBeUndefined();
    expect(FakeWebSocket.instances[0]!.url).toBe('ws://kodi:9090/jsonrpc');
  });

  it('rejects connect() when the socket errors before opening', async () => {
    const transport = make();
    const connecting = transport.connect();
    FakeWebSocket.instances[0]!.fail();
    await expect(connecting).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects connect() after the timeout', async () => {
    vi.useFakeTimers();
    const transport = make(100);
    const connecting = transport.connect();
    const assertion = expect(connecting).rejects.toBeInstanceOf(TransportError);
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(FakeWebSocket.instances[0]!.closeCalls).toBe(1);
  });

  it('sends payloads and forwards string messages', async () => {
    const transport = make();
    const onMessage = vi.fn();
    transport.onMessage = onMessage;
    const connecting = transport.connect();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    await connecting;
    await transport.send('{"x":1}');
    expect(socket.sent).toEqual(['{"x":1}']);
    socket.onmessage?.({ data: '{"y":2}' });
    expect(onMessage).toHaveBeenCalledWith('{"y":2}');
  });

  it('rejects send() when not open', async () => {
    const transport = make();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
  });

  it('calls onClose when the server closes an open socket', async () => {
    const transport = make();
    const onClose = vi.fn();
    transport.onClose = onClose;
    const connecting = transport.connect();
    FakeWebSocket.instances[0]!.open();
    await connecting;
    FakeWebSocket.instances[0]!.serverClose();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onClose.mock.calls[0]![0]).toBeInstanceOf(TransportError);
  });

  it('does not call onClose on intentional close()', async () => {
    const transport = make();
    const onClose = vi.fn();
    transport.onClose = onClose;
    const connecting = transport.connect();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    await connecting;
    transport.close();
    socket.serverClose();
    expect(onClose).not.toHaveBeenCalled();
    expect(socket.closeCalls).toBe(1);
  });
});
```

- [ ] **Step 2: Write the failing HTTP tests**

`tests/unit/kodi/rpc/http-transport.test.ts`:
```ts
import { describe, expect, it, vi } from 'vitest';
import { TransportError } from '../../../../src/lib/kodi/rpc/errors';
import { HttpTransport } from '../../../../src/lib/kodi/rpc/http-transport';

function okResponse(body: string) {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('HttpTransport', () => {
  it('connects by pinging Kodi', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse('{"id":0,"jsonrpc":"2.0","result":"pong"}'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await transport.connect();
    expect(fetchImpl).toHaveBeenCalledWith('/jsonrpc', expect.objectContaining({ method: 'POST' }));
    const body = JSON.parse(fetchImpl.mock.calls[0]![1].body as string);
    expect(body.method).toBe('JSONRPC.Ping');
  });

  it('rejects connect() on network failure', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await expect(transport.connect()).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects connect() on non-2xx status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('nope', { status: 401 }));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await expect(transport.connect()).rejects.toBeInstanceOf(TransportError);
  });

  it('posts payloads and forwards the response text to onMessage', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse('{"result":"pong"}'))
      .mockResolvedValueOnce(okResponse('{"id":5,"jsonrpc":"2.0","result":"OK"}'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    const onMessage = vi.fn();
    transport.onMessage = onMessage;
    await transport.connect();
    await transport.send('{"id":5}');
    expect(fetchImpl.mock.calls[1]![1].body).toBe('{"id":5}');
    expect(onMessage).toHaveBeenCalledWith('{"id":5,"jsonrpc":"2.0","result":"OK"}');
  });

  it('signals onClose and rejects when a request fails after connecting', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse('{"result":"pong"}'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    const onClose = vi.fn();
    transport.onClose = onClose;
    await transport.connect();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('rejects send() after close()', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse('{"result":"pong"}'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await transport.connect();
    transport.close();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/kodi/rpc/websocket-transport.test.ts tests/unit/kodi/rpc/http-transport.test.ts`
Expected: FAIL, because the modules cannot be resolved.

- [ ] **Step 4: Implement the transports**

`src/lib/kodi/rpc/websocket-transport.ts`:
```ts
import { TransportError } from './errors';
import type { Transport } from './types';

const OPEN = 1;

export class WebSocketTransport implements Transport {
  readonly kind = 'websocket' as const;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;

  readonly #url: string;
  readonly #connectTimeoutMs: number;
  readonly #WebSocketImpl: typeof WebSocket;
  #socket: WebSocket | null = null;

  constructor(
    url: string,
    options: { connectTimeoutMs?: number; WebSocketImpl?: typeof WebSocket } = {},
  ) {
    this.#url = url;
    this.#connectTimeoutMs = options.connectTimeoutMs ?? 4000;
    this.#WebSocketImpl = options.WebSocketImpl ?? WebSocket;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new this.#WebSocketImpl(this.#url);
      let opened = false;
      const timer = setTimeout(() => {
        socket.close();
        reject(new TransportError(`WebSocket connect timeout: ${this.#url}`));
      }, this.#connectTimeoutMs);

      socket.onopen = () => {
        opened = true;
        clearTimeout(timer);
        this.#socket = socket;
        resolve();
      };
      socket.onmessage = (event: MessageEvent) => {
        if (typeof event.data === 'string') this.onMessage?.(event.data);
      };
      socket.onerror = () => {
        if (!opened) {
          clearTimeout(timer);
          reject(new TransportError(`WebSocket connect failed: ${this.#url}`));
        }
      };
      socket.onclose = (event: CloseEvent) => {
        clearTimeout(timer);
        if (!opened) {
          reject(new TransportError(`WebSocket closed before open: ${this.#url}`));
          return;
        }
        this.#socket = null;
        this.onClose?.(new TransportError(`WebSocket closed (${event.code})`));
      };
    });
  }

  async send(payload: string): Promise<void> {
    const socket = this.#socket;
    if (!socket || socket.readyState !== OPEN) throw new TransportError('WebSocket not open');
    socket.send(payload);
  }

  close(): void {
    const socket = this.#socket;
    this.#socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close();
    }
  }
}
```

`src/lib/kodi/rpc/http-transport.ts`:
```ts
import { TransportError } from './errors';
import type { Transport } from './types';

const PING = JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'JSONRPC.Ping' });

export class HttpTransport implements Transport {
  readonly kind = 'http' as const;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;

  readonly #url: string;
  readonly #fetch: typeof fetch;
  #open = false;

  constructor(url: string, options: { fetchImpl?: typeof fetch } = {}) {
    this.#url = url;
    this.#fetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  async connect(): Promise<void> {
    await this.#post(PING);
    this.#open = true;
  }

  async send(payload: string): Promise<void> {
    if (!this.#open) throw new TransportError('HTTP transport closed');
    const text = await this.#post(payload);
    this.onMessage?.(text);
  }

  close(): void {
    this.#open = false;
  }

  async #post(body: string): Promise<string> {
    let response: Response;
    try {
      response = await this.#fetch(this.#url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
    } catch (cause) {
      const error = new TransportError(`HTTP request failed: ${this.#url}`, { cause });
      if (this.#open) {
        this.#open = false;
        this.onClose?.(error);
      }
      throw error;
    }
    if (!response.ok) throw new TransportError(`HTTP ${response.status} from ${this.#url}`);
    return response.text();
  }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/kodi/rpc`
Expected: PASS. All client and transport tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/kodi/rpc tests/unit/kodi/rpc
git commit -m "feat(rpc): WebSocket and HTTP transports" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Connection management (endpoints, reconnect, fallback)

**Files:**
- Create: `src/lib/connection/endpoints.ts`, `src/lib/connection/settings.ts`, `src/lib/connection/probe.ts`, `src/lib/connection/connection.svelte.ts`
- Test: `tests/unit/connection/endpoints.test.ts`, `tests/unit/connection/settings.test.ts`, `tests/unit/connection/connection.test.ts`, `tests/unit/connection/probe.test.ts`

**Interfaces:**
- Consumes: `JsonRpcClient`, `Transport`, `TransportKind`, `RpcCaller`, `HttpTransport`, `TransportError` (Tasks 4–5).
- Produces:
  ```ts
  // endpoints.ts
  type ConnectionOverrides = { host?: string; httpPort?: number; wsPort?: number };
  type Endpoints = { httpBase: string; httpRpcUrl: string; wsRpcUrl: string };
  function resolveEndpoints(loc: { protocol: string; hostname: string; host: string }, overrides: ConnectionOverrides, dev: boolean): Endpoints;
  // settings.ts
  const CONNECTION_STORAGE_KEY = 'mc.connection';
  function loadOverrides(storage: Storage): ConnectionOverrides;
  function saveOverrides(storage: Storage, overrides: ConnectionOverrides): void;
  // probe.ts
  function describeKodi(rpc: RpcCaller): Promise<string>;           // e.g. "Kodi 21.2"
  function probeKodi(httpRpcUrl: string, fetchImpl?: typeof fetch): Promise<string>;
  // connection.svelte.ts
  type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';
  interface TransportFactory { websocket(url: string): Transport; http(url: string): Transport }
  function backoffDelay(attempt: number): number;
  class Connection {
    constructor(options: { endpoints: Endpoints; transports: TransportFactory; client?: JsonRpcClient });
    status: ConnectionStatus;          // $state
    mode: TransportKind | null;        // $state
    readonly client: JsonRpcClient;
    start(): void; stop(): void; retryNow(): void;
    checkAlive(): Promise<void>;       // call on visibilitychange → visible
    onConnected(listener: () => void): () => void; // after every (re)connect and successful checkAlive
  }
  ```

- [ ] **Step 1: Write the failing tests for endpoints, settings and probe**

`tests/unit/connection/endpoints.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { resolveEndpoints } from '../../../src/lib/connection/endpoints';

const kodiPage = { protocol: 'http:', hostname: '192.168.1.20', host: '192.168.1.20:8080' };
const devPage = { protocol: 'http:', hostname: 'localhost', host: 'localhost:5173' };

describe('resolveEndpoints', () => {
  it('uses the page origin for HTTP and port 9090 for WebSocket when served by Kodi', () => {
    expect(resolveEndpoints(kodiPage, {}, false)).toEqual({
      httpBase: '',
      httpRpcUrl: '/jsonrpc',
      wsRpcUrl: 'ws://192.168.1.20:9090/jsonrpc',
    });
  });

  it('honours a WebSocket port override', () => {
    expect(resolveEndpoints(kodiPage, { wsPort: 9999 }, false).wsRpcUrl).toBe(
      'ws://192.168.1.20:9999/jsonrpc',
    );
  });

  it('routes everything through the Vite proxy in dev without a host override', () => {
    expect(resolveEndpoints(devPage, {}, true)).toEqual({
      httpBase: '',
      httpRpcUrl: '/jsonrpc',
      wsRpcUrl: 'ws://localhost:5173/kodi-ws',
    });
  });

  it('targets an explicit host directly, in dev and prod', () => {
    const expected = {
      httpBase: 'http://kodi.local:8081',
      httpRpcUrl: 'http://kodi.local:8081/jsonrpc',
      wsRpcUrl: 'ws://kodi.local:9091/jsonrpc',
    };
    const overrides = { host: ' kodi.local ', httpPort: 8081, wsPort: 9091 };
    expect(resolveEndpoints(devPage, overrides, true)).toEqual(expected);
    expect(resolveEndpoints(kodiPage, overrides, false)).toEqual(expected);
  });

  it('defaults the HTTP port to 8080 for an explicit host', () => {
    expect(resolveEndpoints(kodiPage, { host: 'pi' }, false).httpBase).toBe('http://pi:8080');
  });
});
```

`tests/unit/connection/settings.test.ts`:
```ts
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONNECTION_STORAGE_KEY,
  loadOverrides,
  saveOverrides,
} from '../../../src/lib/connection/settings';

describe('connection settings', () => {
  beforeEach(() => localStorage.clear());

  it('returns empty overrides when nothing is stored', () => {
    expect(loadOverrides(localStorage)).toEqual({});
  });

  it('round-trips overrides', () => {
    saveOverrides(localStorage, { host: 'pi', httpPort: 8080, wsPort: 9090 });
    expect(loadOverrides(localStorage)).toEqual({ host: 'pi', httpPort: 8080, wsPort: 9090 });
  });

  it('drops invalid fields and survives garbage', () => {
    localStorage.setItem(CONNECTION_STORAGE_KEY, '{"host":5,"httpPort":"x","wsPort":70000}');
    expect(loadOverrides(localStorage)).toEqual({});
    localStorage.setItem(CONNECTION_STORAGE_KEY, 'not json');
    expect(loadOverrides(localStorage)).toEqual({});
  });

  it('removes the key when saving empty overrides', () => {
    saveOverrides(localStorage, { host: 'pi' });
    saveOverrides(localStorage, {});
    expect(localStorage.getItem(CONNECTION_STORAGE_KEY)).toBeNull();
  });
});
```

`tests/unit/connection/probe.test.ts`:
```ts
import { describe, expect, it, vi } from 'vitest';
import { describeKodi, probeKodi } from '../../../src/lib/connection/probe';

const appProps = { name: 'Kodi', version: { major: 21, minor: 2, revision: '', tag: 'stable' } };

describe('describeKodi', () => {
  it('formats name and version, hiding the "stable" tag', async () => {
    const rpc = { call: vi.fn().mockResolvedValue(appProps), on: vi.fn() };
    await expect(describeKodi(rpc)).resolves.toBe('Kodi 21.2');
    expect(rpc.call).toHaveBeenCalledWith('Application.GetProperties', {
      properties: ['name', 'version'],
    });
  });

  it('shows non-stable tags', async () => {
    const rpc = {
      call: vi.fn().mockResolvedValue({ ...appProps, version: { ...appProps.version, tag: 'beta' } }),
      on: vi.fn(),
    };
    await expect(describeKodi(rpc)).resolves.toBe('Kodi 21.2 beta');
  });
});

describe('probeKodi', () => {
  it('pings and describes Kodi over a throwaway HTTP connection', async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(init.body as string) as { id: number; method: string };
      const result = request.method === 'JSONRPC.Ping' ? 'pong' : appProps;
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
    });
    await expect(probeKodi('http://pi:8080/jsonrpc', fetchImpl as typeof fetch)).resolves.toBe(
      'Kodi 21.2',
    );
  });

  it('rejects when Kodi is unreachable', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(probeKodi('http://pi:8080/jsonrpc', fetchImpl)).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Write the failing Connection tests**

`tests/unit/connection/connection.test.ts`:
```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backoffDelay,
  Connection,
  OFFLINE_AFTER_MS,
  WS_UPGRADE_INTERVAL_MS,
} from '../../../src/lib/connection/connection.svelte';
import { TransportError } from '../../../src/lib/kodi/rpc/errors';
import type { TransportKind } from '../../../src/lib/kodi/rpc/types';
import { FakeTransport } from '../../helpers/fake-transport';

const endpoints = { httpBase: '', httpRpcUrl: '/jsonrpc', wsRpcUrl: 'ws://kodi:9090/jsonrpc' };

/** Each created transport takes the next planned outcome for its kind; missing = fail. */
function setup(plan: { websocket: boolean[]; http: boolean[] }) {
  const created: FakeTransport[] = [];
  const make = (kind: TransportKind) => () => {
    const transport = new FakeTransport(kind);
    const ok = plan[kind].shift() ?? false;
    transport.connectResult = ok ? 'ok' : new TransportError('refused');
    created.push(transport);
    return transport;
  };
  const connection = new Connection({
    endpoints,
    transports: { websocket: make('websocket'), http: make('http') },
  });
  const connected = vi.fn();
  connection.onConnected(connected);
  return { connection, created, connected, plan };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('backoffDelay', () => {
  it('doubles from 500 ms up to 10 s', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(backoffDelay)).toEqual([
      500, 1000, 2000, 4000, 8000, 10000, 10000,
    ]);
  });
});

describe('Connection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts in connecting and connects over WebSocket', async () => {
    const { connection, connected } = setup({ websocket: [true], http: [] });
    expect(connection.status).toBe('connecting');
    connection.start();
    await flush();
    expect(connection.status).toBe('connected');
    expect(connection.mode).toBe('websocket');
    expect(connection.client.transportKind).toBe('websocket');
    expect(connected).toHaveBeenCalledOnce();
  });

  it('falls back to HTTP and upgrades to WebSocket later', async () => {
    const { connection, connected, created } = setup({ websocket: [false, true], http: [true] });
    connection.start();
    await flush();
    expect(connection.mode).toBe('http');
    await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
    expect(connection.mode).toBe('websocket');
    expect(connected).toHaveBeenCalledTimes(2);
    expect(created.find((t) => t.kind === 'http')!.closed).toBe(true);
  });

  it('keeps retrying the upgrade while WebSocket is unavailable', async () => {
    const { connection, created } = setup({ websocket: [false, false, true], http: [true] });
    connection.start();
    await flush();
    await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
    expect(connection.mode).toBe('http');
    await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
    expect(connection.mode).toBe('websocket');
    expect(created.filter((t) => t.kind === 'websocket')).toHaveLength(3);
  });

  it('retries with backoff and goes offline after 30 s', async () => {
    const { connection, plan } = setup({ websocket: [], http: [] });
    connection.start();
    await flush();
    expect(connection.status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS + 6000);
    expect(connection.status).toBe('offline');
    plan.websocket.push(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(connection.status).toBe('connected');
  });

  it('reconnects after an unexpected drop', async () => {
    const { connection, created, connected, plan } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    const pending = connection.client.call('JSONRPC.Ping');
    created[0]!.drop();
    await expect(pending).rejects.toBeInstanceOf(TransportError);
    expect(connection.status).toBe('reconnecting');
    expect(connection.mode).toBeNull();
    plan.websocket.push(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.status).toBe('connected');
    expect(connected).toHaveBeenCalledTimes(2);
  });

  it('retryNow() attempts immediately', async () => {
    const { connection, plan } = setup({ websocket: [], http: [] });
    connection.start();
    await flush();
    plan.websocket.push(true);
    connection.retryNow();
    await flush();
    expect(connection.status).toBe('connected');
  });

  it('checkAlive() notifies listeners when the ping succeeds', async () => {
    const { connection, created, connected } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    created[0]!.autoRespond = (message) => (message.method === 'JSONRPC.Ping' ? 'pong' : undefined);
    await connection.checkAlive();
    expect(connected).toHaveBeenCalledTimes(2);
  });

  it('checkAlive() reconnects when the ping times out', async () => {
    const { connection, created, connected, plan } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    plan.websocket.push(true);
    const checking = connection.checkAlive();
    await vi.advanceTimersByTimeAsync(2000);
    await checking;
    await flush();
    expect(created[0]!.closed).toBe(true);
    expect(connection.status).toBe('connected');
    expect(created).toHaveLength(2);
    expect(connected).toHaveBeenCalledTimes(2);
  });

  it('stop() closes the transport and stops retrying', async () => {
    const { connection, created } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    connection.stop();
    expect(created[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(created).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/connection`
Expected: FAIL, because the modules cannot be resolved.

- [ ] **Step 4: Implement endpoints, settings and probe**

`src/lib/connection/endpoints.ts`:
```ts
export type ConnectionOverrides = { host?: string; httpPort?: number; wsPort?: number };
export type Endpoints = { httpBase: string; httpRpcUrl: string; wsRpcUrl: string };

export const DEFAULT_HTTP_PORT = 8080;
export const DEFAULT_WS_PORT = 9090;

type PageLocation = { protocol: string; hostname: string; host: string };

/**
 * Without a host override the app talks to the server that served it (Kodi itself in production,
 * the Vite proxy in dev). With a host override it talks to that Kodi directly.
 */
export function resolveEndpoints(
  location: PageLocation,
  overrides: ConnectionOverrides,
  dev: boolean,
): Endpoints {
  const host = overrides.host?.trim();
  if (!host && dev) {
    const wsScheme = location.protocol === 'https:' ? 'wss' : 'ws';
    return { httpBase: '', httpRpcUrl: '/jsonrpc', wsRpcUrl: `${wsScheme}://${location.host}/kodi-ws` };
  }
  const hostname = host || location.hostname;
  const httpBase = host ? `http://${host}:${overrides.httpPort ?? DEFAULT_HTTP_PORT}` : '';
  return {
    httpBase,
    httpRpcUrl: `${httpBase}/jsonrpc`,
    wsRpcUrl: `ws://${hostname}:${overrides.wsPort ?? DEFAULT_WS_PORT}/jsonrpc`,
  };
}
```

`src/lib/connection/settings.ts`:
```ts
import type { ConnectionOverrides } from './endpoints';

export const CONNECTION_STORAGE_KEY = 'mc.connection';

function isPort(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535;
}

export function loadOverrides(storage: Storage): ConnectionOverrides {
  let raw: unknown;
  try {
    raw = JSON.parse(storage.getItem(CONNECTION_STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null) return {};
  const value = raw as Record<string, unknown>;
  const overrides: ConnectionOverrides = {};
  if (typeof value.host === 'string' && value.host.trim()) overrides.host = value.host.trim();
  if (isPort(value.httpPort)) overrides.httpPort = value.httpPort;
  if (isPort(value.wsPort)) overrides.wsPort = value.wsPort;
  return overrides;
}

export function saveOverrides(storage: Storage, overrides: ConnectionOverrides): void {
  if (Object.keys(overrides).length === 0) storage.removeItem(CONNECTION_STORAGE_KEY);
  else storage.setItem(CONNECTION_STORAGE_KEY, JSON.stringify(overrides));
}
```

`src/lib/connection/probe.ts`:
```ts
import { JsonRpcClient } from '../kodi/rpc/client';
import { HttpTransport } from '../kodi/rpc/http-transport';
import type { RpcCaller } from '../kodi/rpc/types';

type ApplicationInfo = {
  name: string;
  version: { major: number; minor: number; tag: string };
};

export async function describeKodi(rpc: RpcCaller): Promise<string> {
  const info = await rpc.call<ApplicationInfo>('Application.GetProperties', {
    properties: ['name', 'version'],
  });
  const tag = info.version.tag && info.version.tag !== 'stable' ? ` ${info.version.tag}` : '';
  return `${info.name} ${info.version.major}.${info.version.minor}${tag}`;
}

/** Test a Kodi address without touching the app's live connection. */
export async function probeKodi(httpRpcUrl: string, fetchImpl?: typeof fetch): Promise<string> {
  const transport = new HttpTransport(httpRpcUrl, { fetchImpl });
  await transport.connect();
  const client = new JsonRpcClient({ timeoutMs: 4000 });
  client.attach(transport);
  try {
    return await describeKodi(client);
  } finally {
    client.detach();
    transport.close();
  }
}
```

- [ ] **Step 5: Implement the Connection class**

`src/lib/connection/connection.svelte.ts`:
```ts
import { JsonRpcClient } from '../kodi/rpc/client';
import type { Transport, TransportKind } from '../kodi/rpc/types';
import type { Endpoints } from './endpoints';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface TransportFactory {
  websocket(url: string): Transport;
  http(url: string): Transport;
}

export const OFFLINE_AFTER_MS = 30_000;
export const WS_UPGRADE_INTERVAL_MS = 30_000;
export const ALIVE_CHECK_TIMEOUT_MS = 2_000;

export function backoffDelay(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 10_000);
}

export class Connection {
  status = $state<ConnectionStatus>('connecting');
  mode = $state<TransportKind | null>(null);
  readonly client: JsonRpcClient;

  readonly #endpoints: Endpoints;
  readonly #factory: TransportFactory;
  readonly #listeners = new Set<() => void>();
  #transport: Transport | null = null;
  #attempt = 0;
  #lostAt: number | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #upgradeTimer: ReturnType<typeof setTimeout> | undefined;
  #connecting = false;
  #stopped = false;

  constructor(options: { endpoints: Endpoints; transports: TransportFactory; client?: JsonRpcClient }) {
    this.#endpoints = options.endpoints;
    this.#factory = options.transports;
    this.client = options.client ?? new JsonRpcClient();
  }

  start(): void {
    this.#stopped = false;
    void this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#upgradeTimer);
    const transport = this.#transport;
    this.#transport = null;
    if (transport) {
      transport.onClose = null;
      transport.close();
    }
    this.client.detach();
    this.mode = null;
  }

  onConnected(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  retryNow(): void {
    if (this.#stopped || this.#transport) return;
    clearTimeout(this.#retryTimer);
    void this.#connect();
  }

  /** Verify a possibly stale connection (e.g. after iOS resumed the page) and resync listeners. */
  async checkAlive(): Promise<void> {
    const transport = this.#transport;
    if (!transport) {
      this.retryNow();
      return;
    }
    const alive = await this.#ping();
    if (this.#transport !== transport) return;
    if (alive) {
      this.#notify();
      return;
    }
    transport.onClose = null;
    transport.close();
    this.#lost(transport);
    this.retryNow();
  }

  async #ping(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ALIVE_CHECK_TIMEOUT_MS);
    });
    const ping = this.client.call('JSONRPC.Ping').then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([ping, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async #connect(): Promise<void> {
    if (this.#connecting || this.#stopped) return;
    this.#connecting = true;
    try {
      const transport = await this.#open();
      if (this.#stopped) {
        transport?.close();
        return;
      }
      if (transport) this.#adopt(transport);
      else this.#failed();
    } finally {
      this.#connecting = false;
    }
  }

  async #open(): Promise<Transport | null> {
    const candidates = [
      () => this.#factory.websocket(this.#endpoints.wsRpcUrl),
      () => this.#factory.http(this.#endpoints.httpRpcUrl),
    ];
    for (const create of candidates) {
      const transport = create();
      try {
        await transport.connect();
        return transport;
      } catch {
        transport.close();
      }
    }
    return null;
  }

  #adopt(transport: Transport): void {
    this.#transport = transport;
    this.client.attach(transport);
    transport.onClose = () => this.#lost(transport);
    this.#attempt = 0;
    this.#lostAt = null;
    this.mode = transport.kind;
    this.status = 'connected';
    if (transport.kind === 'http') this.#scheduleUpgrade();
    this.#notify();
  }

  #lost(transport: Transport): void {
    if (this.#transport !== transport) return;
    this.#transport = null;
    this.client.detach();
    this.mode = null;
    clearTimeout(this.#upgradeTimer);
    this.#lostAt = Date.now();
    this.#attempt = 0;
    this.#failed();
  }

  #failed(): void {
    this.#lostAt ??= Date.now();
    this.status = Date.now() - this.#lostAt >= OFFLINE_AFTER_MS ? 'offline' : 'reconnecting';
    const delay = backoffDelay(this.#attempt);
    this.#attempt += 1;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => void this.#connect(), delay);
  }

  #scheduleUpgrade(): void {
    clearTimeout(this.#upgradeTimer);
    this.#upgradeTimer = setTimeout(() => void this.#tryUpgrade(), WS_UPGRADE_INTERVAL_MS);
  }

  async #tryUpgrade(): Promise<void> {
    const current = this.#transport;
    if (!current || current.kind !== 'http' || this.#stopped) return;
    const socket = this.#factory.websocket(this.#endpoints.wsRpcUrl);
    try {
      await socket.connect();
    } catch {
      socket.close();
      this.#scheduleUpgrade();
      return;
    }
    if (this.#transport !== current || this.#stopped) {
      socket.close();
      return;
    }
    current.onClose = null;
    current.close();
    this.#adopt(socket);
  }

  #notify(): void {
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Connection listener failed', error);
      }
    }
  }
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/connection`
Expected: PASS. If the offline test fails, recompute it: retries happen at 0.5, 1.5, 3.5, 7.5, 15.5, 25.5 and 35.5 s, and 36 s is past the 35.5 s attempt, which is the first one at or after 30 s.

- [ ] **Step 7: Commit**

```bash
git add src/lib/connection tests/unit/connection
git commit -m "feat(connection): endpoint resolution, reconnect with backoff, HTTP fallback" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Typed Kodi API wrappers

**Files:**
- Create: `src/lib/kodi/api/types.ts`, `src/lib/kodi/api/api.ts`, `tests/helpers/fake-rpc.ts`
- Test: `tests/unit/kodi/api/api.test.ts`

**Interfaces:**
- Consumes: `RpcCaller` (Task 4).
- Produces (`src/lib/kodi/api/types.ts`): `KodiTime`, `toKodiTime(seconds)`, `fromKodiTime(time)`, `KodiAlbum`, `KodiSong`, `KodiActivePlayer`, `KodiPlayerItem`, `KodiPlayerProperties`, `KodiApplicationProperties`, `KodiRepeat = 'off' | 'one' | 'all'`, `KodiNotifications` (map of notification name → data type), `KodiNotificationName`.
- Produces (`src/lib/kodi/api/api.ts`), `class KodiApi`, constructed with `new KodiApi(rpc: RpcCaller)`, with these methods:
  `on(name, handler)`, `getAlbums()`, `getAlbumDetails(albumid)`, `getAlbumSongs(albumid)`, `getActivePlayers()`, `getPlayerItem(playerid)`, `getPlayerProperties(playerid)`, `getApplicationProperties()`, `playPause(playerid)`, `goTo(playerid, 'next' | 'previous')`, `seek(playerid, seconds)`, `setShuffle(playerid, boolean)`, `setRepeat(playerid, KodiRepeat)`, `playlistClear()`, `playlistAddSongs(songids)`, `openPlaylist(position, shuffled)`, `setVolume('increment' | 'decrement')`, `setMute('toggle')`, `executeAction('volumeup' | 'volumedown' | 'mute')`, `isScanningMusic()`, `scanAudioLibrary()`, `cleanAudioLibrary()`.
- Produces (`tests/helpers/fake-rpc.ts`): `FakeRpc` with `respond(method, valueOrFn)`, `emit(method, data)`, `calls`, `methods()`. It is reused by Tasks 9–12.

- [ ] **Step 1: Write the Kodi types and the FakeRpc helper**

`src/lib/kodi/api/types.ts`:
```ts
export type KodiTime = { hours: number; minutes: number; seconds: number; milliseconds: number };

export function toKodiTime(totalSeconds: number): KodiTime {
  const whole = Math.max(0, Math.floor(totalSeconds));
  return {
    hours: Math.floor(whole / 3600),
    minutes: Math.floor((whole % 3600) / 60),
    seconds: whole % 60,
    milliseconds: Math.round((Math.max(0, totalSeconds) - whole) * 1000),
  };
}

export function fromKodiTime(time: KodiTime): number {
  return time.hours * 3600 + time.minutes * 60 + time.seconds + time.milliseconds / 1000;
}

export const AUDIO_PLAYLIST_ID = 0;

export type KodiRepeat = 'off' | 'one' | 'all';

export type KodiAlbum = {
  albumid: number;
  label: string;
  title: string;
  displayartist: string;
  year: number;
  thumbnail: string;
  compilation: boolean;
};

export type KodiSong = {
  songid: number;
  label: string;
  title: string;
  displayartist: string;
  albumid: number;
  album: string;
  track: number;
  disc: number;
  duration: number;
  thumbnail: string;
};

export type KodiActivePlayer = {
  playerid: number;
  playertype: string;
  type: 'audio' | 'video' | 'picture';
};

export type KodiPlayerItem = {
  id?: number;
  type: string;
  label: string;
  title?: string;
  displayartist?: string;
  artist?: string[];
  album?: string;
  albumid?: number;
  duration?: number;
  thumbnail?: string;
};

export type KodiPlayerProperties = {
  speed: number;
  time: KodiTime;
  totaltime: KodiTime;
  position: number;
  shuffled: boolean;
  repeat: KodiRepeat;
  playlistid: number;
};

export type KodiApplicationProperties = { volume: number; muted: boolean };

type PlayerRef = { playerid: number; speed: number };
type ItemRef = { id?: number; type: string };

export type KodiNotifications = {
  'Player.OnPlay': { item: ItemRef; player: PlayerRef };
  'Player.OnResume': { item: ItemRef; player: PlayerRef };
  'Player.OnAVStart': { item: ItemRef; player: PlayerRef };
  'Player.OnPause': { item: ItemRef; player: PlayerRef };
  'Player.OnStop': { end: boolean; item: ItemRef };
  'Player.OnSeek': { item: ItemRef; player: PlayerRef & { time: KodiTime; seekoffset: KodiTime } };
  'Player.OnPropertyChanged': {
    player: { playerid: number };
    property: { shuffled?: boolean; repeat?: KodiRepeat };
  };
  'Application.OnVolumeChanged': { volume: number; muted: boolean };
  'AudioLibrary.OnScanStarted': null;
  'AudioLibrary.OnScanFinished': null;
  'AudioLibrary.OnCleanStarted': null;
  'AudioLibrary.OnCleanFinished': null;
};

export type KodiNotificationName = keyof KodiNotifications;
```

`tests/helpers/fake-rpc.ts`:
```ts
import type { RpcCaller } from '../../src/lib/kodi/rpc/types';

type Responder = unknown | ((params: Record<string, unknown> | undefined) => unknown);

/** In-memory RpcCaller: scripted responses per method, recorded calls, emit() for notifications. */
export class FakeRpc implements RpcCaller {
  readonly calls: Array<{ method: string; params?: Record<string, unknown> }> = [];
  readonly #responders = new Map<string, Responder>();
  readonly #handlers = new Map<string, Set<(data: unknown) => void>>();

  respond(method: string, responder: Responder): this {
    this.#responders.set(method, responder);
    return this;
  }

  async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    this.calls.push(params === undefined ? { method } : { method, params });
    if (!this.#responders.has(method)) throw new Error(`FakeRpc: no responder for ${method}`);
    const responder = this.#responders.get(method);
    const result = typeof responder === 'function' ? await responder(params) : responder;
    return result as T;
  }

  on(method: string, handler: (data: unknown) => void): () => void {
    let set = this.#handlers.get(method);
    if (!set) {
      set = new Set();
      this.#handlers.set(method, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  emit(method: string, data: unknown): void {
    for (const handler of this.#handlers.get(method) ?? []) handler(data);
  }

  methods(): string[] {
    return this.calls.map((c) => c.method);
  }

  reset(): void {
    this.calls.length = 0;
  }
}
```

- [ ] **Step 2: Write the failing tests**

`tests/unit/kodi/api/api.test.ts`:
```ts
import { describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../../src/lib/kodi/api/api';
import { fromKodiTime, toKodiTime } from '../../../../src/lib/kodi/api/types';
import { FakeRpc } from '../../../helpers/fake-rpc';

describe('Kodi time conversion', () => {
  it('round-trips seconds', () => {
    expect(toKodiTime(3723.5)).toEqual({ hours: 1, minutes: 2, seconds: 3, milliseconds: 500 });
    expect(fromKodiTime({ hours: 1, minutes: 2, seconds: 3, milliseconds: 500 })).toBe(3723.5);
    expect(toKodiTime(-5)).toEqual({ hours: 0, minutes: 0, seconds: 0, milliseconds: 0 });
  });
});

describe('KodiApi requests', () => {
  const cases: Array<[string, (api: KodiApi) => Promise<unknown>, string, unknown]> = [
    ['playPause', (a) => a.playPause(0), 'Player.PlayPause', { playerid: 0 }],
    ['goTo next', (a) => a.goTo(0, 'next'), 'Player.GoTo', { playerid: 0, to: 'next' }],
    [
      'seek',
      (a) => a.seek(0, 75),
      'Player.Seek',
      { playerid: 0, value: { time: { hours: 0, minutes: 1, seconds: 15, milliseconds: 0 } } },
    ],
    ['setShuffle', (a) => a.setShuffle(0, true), 'Player.SetShuffle', { playerid: 0, shuffle: true }],
    ['setRepeat', (a) => a.setRepeat(0, 'all'), 'Player.SetRepeat', { playerid: 0, repeat: 'all' }],
    ['playlistClear', (a) => a.playlistClear(), 'Playlist.Clear', { playlistid: 0 }],
    [
      'playlistAddSongs',
      (a) => a.playlistAddSongs([3, 4]),
      'Playlist.Add',
      { playlistid: 0, item: [{ songid: 3 }, { songid: 4 }] },
    ],
    ['openPlaylist', (a) => a.openPlaylist(2, false), 'Player.Open', { item: { playlistid: 0, position: 2 } }],
    [
      'openPlaylist shuffled',
      (a) => a.openPlaylist(1, true),
      'Player.Open',
      { item: { playlistid: 0, position: 1 }, options: { shuffled: true } },
    ],
    ['setVolume', (a) => a.setVolume('increment'), 'Application.SetVolume', { volume: 'increment' }],
    ['setMute', (a) => a.setMute('toggle'), 'Application.SetMute', { mute: 'toggle' }],
    ['executeAction', (a) => a.executeAction('volumeup'), 'Input.ExecuteAction', { action: 'volumeup' }],
    ['scan', (a) => a.scanAudioLibrary(), 'AudioLibrary.Scan', { showdialogs: false }],
    ['clean', (a) => a.cleanAudioLibrary(), 'AudioLibrary.Clean', { showdialogs: false }],
  ];

  it.each(cases)('%s', async (_name, invoke, method, params) => {
    const rpc = new FakeRpc().respond(method, 'OK');
    await invoke(new KodiApi(rpc));
    expect(rpc.calls).toEqual([{ method, params }]);
  });
});

describe('KodiApi responses', () => {
  it('getAlbums requests grid properties sorted by title and unwraps the list', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { albums: [{ albumid: 1 }] });
    await expect(new KodiApi(rpc).getAlbums()).resolves.toEqual([{ albumid: 1 }]);
    expect(rpc.calls[0]!.params).toEqual({
      properties: ['title', 'displayartist', 'year', 'thumbnail', 'compilation'],
      sort: { method: 'title', ignorearticle: true },
    });
  });

  it('getAlbums returns [] for an empty library (Kodi omits the key)', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).getAlbums()).resolves.toEqual([]);
  });

  it('getAlbumDetails unwraps albumdetails', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbumDetails', { albumdetails: { albumid: 7 } });
    await expect(new KodiApi(rpc).getAlbumDetails(7)).resolves.toEqual({ albumid: 7 });
    expect(rpc.calls[0]!.params).toMatchObject({ albumid: 7 });
  });

  it('getAlbumSongs filters by album', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', { songs: [{ songid: 1 }] });
    await expect(new KodiApi(rpc).getAlbumSongs(7)).resolves.toEqual([{ songid: 1 }]);
    expect(rpc.calls[0]!.params).toEqual({
      filter: { albumid: 7 },
      properties: ['title', 'displayartist', 'albumid', 'album', 'track', 'disc', 'duration', 'thumbnail'],
      sort: { method: 'track' },
    });
  });

  it('getPlayerItem unwraps item', async () => {
    const rpc = new FakeRpc().respond('Player.GetItem', { item: { id: 1, type: 'song', label: 'x' } });
    await expect(new KodiApi(rpc).getPlayerItem(0)).resolves.toEqual({ id: 1, type: 'song', label: 'x' });
  });

  it('isScanningMusic reads the Library.IsScanningMusic info boolean', async () => {
    const rpc = new FakeRpc().respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': true });
    await expect(new KodiApi(rpc).isScanningMusic()).resolves.toBe(true);
    expect(rpc.calls[0]).toEqual({
      method: 'XBMC.GetInfoBooleans',
      params: { booleans: ['Library.IsScanningMusic'] },
    });
  });

  it('on() subscribes to typed notifications', () => {
    const rpc = new FakeRpc();
    const handler = vi.fn();
    new KodiApi(rpc).on('Application.OnVolumeChanged', handler);
    rpc.emit('Application.OnVolumeChanged', { volume: 50, muted: false });
    expect(handler).toHaveBeenCalledWith({ volume: 50, muted: false });
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/kodi/api`
Expected: FAIL, because `src/lib/kodi/api/api` cannot be resolved.

- [ ] **Step 4: Implement KodiApi**

`src/lib/kodi/api/api.ts`:
```ts
import type { RpcCaller } from '../rpc/types';
import {
  AUDIO_PLAYLIST_ID,
  toKodiTime,
  type KodiActivePlayer,
  type KodiAlbum,
  type KodiApplicationProperties,
  type KodiNotificationName,
  type KodiNotifications,
  type KodiPlayerItem,
  type KodiPlayerProperties,
  type KodiRepeat,
  type KodiSong,
} from './types';

const ALBUM_PROPERTIES = ['title', 'displayartist', 'year', 'thumbnail', 'compilation'];
const SONG_PROPERTIES = ['title', 'displayartist', 'albumid', 'album', 'track', 'disc', 'duration', 'thumbnail'];
const PLAYER_ITEM_PROPERTIES = ['title', 'displayartist', 'artist', 'album', 'albumid', 'duration', 'thumbnail'];
const PLAYER_PROPERTIES = ['speed', 'time', 'totaltime', 'position', 'shuffled', 'repeat', 'playlistid'];

export class KodiApi {
  readonly #rpc: RpcCaller;

  constructor(rpc: RpcCaller) {
    this.#rpc = rpc;
  }

  on<N extends KodiNotificationName>(
    name: N,
    handler: (data: KodiNotifications[N]) => void,
  ): () => void {
    return this.#rpc.on(name, handler as (data: unknown) => void);
  }

  // --- library ---
  async getAlbums(): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      properties: ALBUM_PROPERTIES,
      sort: { method: 'title', ignorearticle: true },
    });
    return result.albums ?? [];
  }

  async getAlbumDetails(albumid: number): Promise<KodiAlbum> {
    const result = await this.#rpc.call<{ albumdetails: KodiAlbum }>('AudioLibrary.GetAlbumDetails', {
      albumid,
      properties: ALBUM_PROPERTIES,
    });
    return result.albumdetails;
  }

  async getAlbumSongs(albumid: number): Promise<KodiSong[]> {
    const result = await this.#rpc.call<{ songs?: KodiSong[] }>('AudioLibrary.GetSongs', {
      filter: { albumid },
      properties: SONG_PROPERTIES,
      sort: { method: 'track' },
    });
    return result.songs ?? [];
  }

  async isScanningMusic(): Promise<boolean> {
    const result = await this.#rpc.call<Record<string, boolean>>('XBMC.GetInfoBooleans', {
      booleans: ['Library.IsScanningMusic'],
    });
    return result['Library.IsScanningMusic'] === true;
  }

  scanAudioLibrary(): Promise<unknown> {
    return this.#rpc.call('AudioLibrary.Scan', { showdialogs: false });
  }

  cleanAudioLibrary(): Promise<unknown> {
    return this.#rpc.call('AudioLibrary.Clean', { showdialogs: false });
  }

  // --- player state ---
  getActivePlayers(): Promise<KodiActivePlayer[]> {
    return this.#rpc.call<KodiActivePlayer[]>('Player.GetActivePlayers');
  }

  async getPlayerItem(playerid: number): Promise<KodiPlayerItem> {
    const result = await this.#rpc.call<{ item: KodiPlayerItem }>('Player.GetItem', {
      playerid,
      properties: PLAYER_ITEM_PROPERTIES,
    });
    return result.item;
  }

  getPlayerProperties(playerid: number): Promise<KodiPlayerProperties> {
    return this.#rpc.call<KodiPlayerProperties>('Player.GetProperties', {
      playerid,
      properties: PLAYER_PROPERTIES,
    });
  }

  getApplicationProperties(): Promise<KodiApplicationProperties> {
    return this.#rpc.call<KodiApplicationProperties>('Application.GetProperties', {
      properties: ['volume', 'muted'],
    });
  }

  // --- player control ---
  playPause(playerid: number): Promise<unknown> {
    return this.#rpc.call('Player.PlayPause', { playerid });
  }

  goTo(playerid: number, to: 'next' | 'previous'): Promise<unknown> {
    return this.#rpc.call('Player.GoTo', { playerid, to });
  }

  seek(playerid: number, seconds: number): Promise<unknown> {
    return this.#rpc.call('Player.Seek', { playerid, value: { time: toKodiTime(seconds) } });
  }

  setShuffle(playerid: number, shuffle: boolean): Promise<unknown> {
    return this.#rpc.call('Player.SetShuffle', { playerid, shuffle });
  }

  setRepeat(playerid: number, repeat: KodiRepeat): Promise<unknown> {
    return this.#rpc.call('Player.SetRepeat', { playerid, repeat });
  }

  // --- playlist ---
  playlistClear(): Promise<unknown> {
    return this.#rpc.call('Playlist.Clear', { playlistid: AUDIO_PLAYLIST_ID });
  }

  playlistAddSongs(songids: readonly number[]): Promise<unknown> {
    return this.#rpc.call('Playlist.Add', {
      playlistid: AUDIO_PLAYLIST_ID,
      item: songids.map((songid) => ({ songid })),
    });
  }

  openPlaylist(position: number, shuffled: boolean): Promise<unknown> {
    const item = { playlistid: AUDIO_PLAYLIST_ID, position };
    return this.#rpc.call('Player.Open', shuffled ? { item, options: { shuffled: true } } : { item });
  }

  // --- volume ---
  setVolume(volume: 'increment' | 'decrement'): Promise<unknown> {
    return this.#rpc.call('Application.SetVolume', { volume });
  }

  setMute(mute: 'toggle'): Promise<unknown> {
    return this.#rpc.call('Application.SetMute', { mute });
  }

  executeAction(action: 'volumeup' | 'volumedown' | 'mute'): Promise<unknown> {
    return this.#rpc.call('Input.ExecuteAction', { action });
  }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/kodi/api`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/kodi/api tests/helpers/fake-rpc.ts tests/unit/kodi/api
git commit -m "feat(kodi): typed wrappers for the JSON-RPC methods we use" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Artwork helper

**Files:**
- Create: `src/lib/artwork/artwork.ts`
- Test: `tests/unit/artwork/artwork.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type ArtworkRef = string & { readonly [brand]: 'ArtworkRef' };   // raw Kodi image:// URL, opaque
  type Placeholder = { initials: string; hue: number };             // hue 0..359
  function toArtworkRef(raw: string | null | undefined): ArtworkRef | undefined;
  function artworkUrl(ref: ArtworkRef, httpBase: string): string;   // `${httpBase}/image/${encodeURIComponent(ref)}`
  function placeholderFor(title: string): Placeholder;
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/artwork/artwork.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { artworkUrl, placeholderFor, toArtworkRef } from '../../../src/lib/artwork/artwork';

describe('artwork', () => {
  it('treats empty thumbnails as missing', () => {
    expect(toArtworkRef('')).toBeUndefined();
    expect(toArtworkRef(undefined)).toBeUndefined();
    expect(toArtworkRef(null)).toBeUndefined();
  });

  it('builds /image/ URLs with the encoded image:// reference', () => {
    const ref = toArtworkRef('image://music@%2fmusic%2fA%2f01.mp3/')!;
    expect(artworkUrl(ref, '')).toBe('/image/image%3A%2F%2Fmusic%40%252fmusic%252fA%252f01.mp3%2F');
    expect(artworkUrl(ref, 'http://pi:8080')).toMatch(/^http:\/\/pi:8080\/image\/image%3A/);
  });

  it('derives initials from the first two words', () => {
    expect(placeholderFor('Kuschelrock 5').initials).toBe('K5');
    expect(placeholderFor('Arrival').initials).toBe('AR');
    expect(placeholderFor('(What’s the Story) Morning Glory').initials).toBe('WT');
    expect(placeholderFor('über den wolken').initials).toBe('ÜD');
    expect(placeholderFor('   ').initials).toBe('?');
  });

  it('derives a stable hue in 0..359', () => {
    const a = placeholderFor('Ohne Cover');
    expect(a.hue).toBe(placeholderFor('Ohne Cover').hue);
    expect(a.hue).toBeGreaterThanOrEqual(0);
    expect(a.hue).toBeLessThan(360);
    expect(placeholderFor('Abbey Road').hue).not.toBe(a.hue);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/artwork`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/artwork/artwork.ts`:
```ts
declare const artworkBrand: unique symbol;

/** Raw Kodi artwork reference (an image:// URL). Opaque outside this module. */
export type ArtworkRef = string & { readonly [artworkBrand]: 'ArtworkRef' };

export type Placeholder = { initials: string; hue: number };

export function toArtworkRef(raw: string | null | undefined): ArtworkRef | undefined {
  return raw ? (raw as ArtworkRef) : undefined;
}

/** httpBase is '' for same-origin, or e.g. 'http://pi:8080' when a host override is configured. */
export function artworkUrl(ref: ArtworkRef, httpBase: string): string {
  return `${httpBase}/image/${encodeURIComponent(ref)}`;
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function placeholderFor(title: string): Placeholder {
  const words = title
    .trim()
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/gu)?.join('') ?? '')
    .filter(Boolean);
  let initials: string;
  if (words.length >= 2) initials = `${words[0]!.charAt(0)}${words[1]!.charAt(0)}`;
  else if (words.length === 1) initials = words[0]!.slice(0, 2);
  else initials = '?';
  return { initials: initials.toLocaleUpperCase('de'), hue: fnv1a(title) % 360 };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/artwork`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/artwork tests/unit/artwork
git commit -m "feat(artwork): Kodi image URLs and deterministic placeholders" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Library domain, live repository and album list

**Files:**
- Create: `src/lib/library/ids.ts`, `src/lib/library/types.ts`, `src/lib/library/sort.ts`, `src/lib/library/mappers.ts`, `src/lib/library/repository.ts`, `src/lib/library/kodi-live-repository.ts`, `src/lib/library/album-list.svelte.ts`, `scripts/record-fixtures.mjs`, `tests/fixtures/kodi/*.json` (recorded)
- Test: `tests/unit/library/ids.test.ts`, `tests/unit/library/sort.test.ts`, `tests/unit/library/mappers.test.ts`, `tests/unit/library/kodi-live-repository.test.ts`, `tests/unit/library/album-list.test.ts`, `tests/unit/library/recorded-fixtures.test.ts`
- Modify: `mise.toml` (task `fixtures:record`)

**Interfaces:**
- Consumes: `KodiApi`, `KodiAlbum`, `KodiSong` (Task 7), `ArtworkRef`, `toArtworkRef` (Task 8).
- Produces:
  ```ts
  // ids.ts
  type AlbumId; type TrackId;                        // branded strings
  function kodiAlbumId(n: number): AlbumId;           // "k:<n>"
  function kodiTrackId(n: number): TrackId;
  function kodiNumericId(id: AlbumId | TrackId): number | null;
  function parseAlbumId(raw: string): AlbumId | null;
  // types.ts
  type AlbumSummary = { id; title; displayArtist; year?; artwork?; sortTitle; sortArtist };
  type AlbumDetail = AlbumSummary & { isCompilation; tracks: Track[]; totalDuration; discCount };
  type Track = { id: TrackId; title; displayArtist; albumId: AlbumId; disc; trackNumber; duration; artwork? };
  // sort.ts
  function sortKey(value: string): string; function indexLetter(key: string): string; function compareKeys(a: string, b: string): number;
  // repository.ts
  interface LibraryRepository { getAlbums(): Promise<AlbumSummary[]>; getAlbum(id: AlbumId): Promise<AlbumDetail> }
  class AlbumNotFoundError extends Error {}
  // kodi-live-repository.ts
  class KodiLiveRepository implements LibraryRepository { constructor(api: KodiApi) }
  // album-list.svelte.ts
  class AlbumList { items: AlbumSummary[] | null; error: Error | null; loading: boolean;
    constructor(repo: LibraryRepository); ensureLoaded(): Promise<void>; refresh(): Promise<void> } // never reject
  ```

- [ ] **Step 1: Write the failing tests for ids, sort and mappers**

`tests/unit/library/ids.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import {
  kodiAlbumId,
  kodiNumericId,
  kodiTrackId,
  parseAlbumId,
} from '../../../src/lib/library/ids';

describe('ids', () => {
  it('encodes Kodi ids with the k: prefix', () => {
    expect(kodiAlbumId(12)).toBe('k:12');
    expect(kodiTrackId(7)).toBe('k:7');
  });

  it('extracts the Kodi number from k: ids only', () => {
    expect(kodiNumericId(kodiAlbumId(12))).toBe(12);
    expect(kodiNumericId('c:abc' as ReturnType<typeof kodiAlbumId>)).toBeNull();
  });

  it('parses album ids from route segments', () => {
    expect(parseAlbumId('k:5')).toBe('k:5');
    expect(parseAlbumId('k:')).toBeNull();
    expect(parseAlbumId('5')).toBeNull();
    expect(parseAlbumId('k:5x')).toBeNull();
  });
});
```

`tests/unit/library/sort.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { compareKeys, indexLetter, sortKey } from '../../../src/lib/library/sort';

describe('sortKey', () => {
  it('lowercases, folds diacritics and ß', () => {
    expect(sortKey('Über den Wolken')).toBe('uber den wolken');
    expect(sortKey('Straße')).toBe('strasse');
    expect(sortKey("Sinéad O'Connor")).toBe("sinead o'connor");
  });

  it('strips one leading article (en + de)', () => {
    expect(sortKey('The Beatles')).toBe('beatles');
    expect(sortKey('Die Ärzte')).toBe('arzte');
    expect(sortKey('Der Plan')).toBe('plan');
    expect(sortKey('Das Boot')).toBe('boot');
    expect(sortKey('Theater')).toBe('theater');
    expect(sortKey('The')).toBe('the');
  });
});

describe('indexLetter', () => {
  it('returns A–Z or # for anything else', () => {
    expect(indexLetter('abba')).toBe('A');
    expect(indexLetter('20 jahre')).toBe('#');
    expect(indexLetter('')).toBe('#');
    expect(indexLetter('(what')).toBe('#');
  });
});

describe('compareKeys', () => {
  it('orders digits before letters', () => {
    expect(['beatles', '20 jahre', 'abba'].sort(compareKeys)).toEqual(['20 jahre', 'abba', 'beatles']);
  });
});
```

`tests/unit/library/mappers.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import type { KodiAlbum, KodiSong } from '../../../src/lib/kodi/api/types';
import { mapAlbumDetail, mapAlbumSummary, mapTrack } from '../../../src/lib/library/mappers';

const album: KodiAlbum = {
  albumid: 8,
  label: 'Zwei Seiten',
  title: 'Zwei Seiten',
  displayartist: 'Testband',
  year: 2001,
  thumbnail: 'image://music@x/',
  compilation: false,
};

function song(id: number, title: string, disc: number, track: number, extra: Partial<KodiSong> = {}): KodiSong {
  return {
    songid: id,
    label: title,
    title,
    displayartist: 'Testband',
    albumid: 8,
    album: 'Zwei Seiten',
    track,
    disc,
    duration: 60,
    thumbnail: 'image://music@x/',
    ...extra,
  };
}

describe('mappers', () => {
  it('maps an album summary with sort keys and opaque ids', () => {
    expect(mapAlbumSummary(album)).toEqual({
      id: 'k:8',
      title: 'Zwei Seiten',
      displayArtist: 'Testband',
      year: 2001,
      artwork: 'image://music@x/',
      sortTitle: 'zwei seiten',
      sortArtist: 'testband',
    });
  });

  it('treats year 0 and empty thumbnail as missing, falls back to label', () => {
    const summary = mapAlbumSummary({ ...album, year: 0, thumbnail: '', title: '', label: 'Fallback' });
    expect(summary.year).toBeUndefined();
    expect(summary.artwork).toBeUndefined();
    expect(summary.title).toBe('Fallback');
  });

  it('maps a track, defaulting disc 0 to 1', () => {
    expect(mapTrack(song(3, 'Dritter Titel', 0, 3))).toEqual({
      id: 'k:3',
      title: 'Dritter Titel',
      displayArtist: 'Testband',
      albumId: 'k:8',
      disc: 1,
      trackNumber: 3,
      duration: 60,
      artwork: 'image://music@x/',
    });
  });

  it('orders tracks by disc then track number and computes totals', () => {
    const detail = mapAlbumDetail(album, [
      song(4, 'Vierter Titel', 2, 1),
      song(2, 'Zweiter Titel', 1, 2),
      song(1, 'Erster Titel', 1, 1),
    ]);
    expect(detail.tracks.map((t) => t.title)).toEqual(['Erster Titel', 'Zweiter Titel', 'Vierter Titel']);
    expect(detail.discCount).toBe(2);
    expect(detail.totalDuration).toBe(180);
    expect(detail.isCompilation).toBe(false);
  });

  it('reports discCount 1 for an album without songs', () => {
    expect(mapAlbumDetail(album, []).discCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/library`
Expected: FAIL, because the modules cannot be resolved.

- [ ] **Step 3: Implement ids, types, sort and mappers**

`src/lib/library/ids.ts`:
```ts
declare const idBrand: unique symbol;

export type AlbumId = string & { readonly [idBrand]: 'AlbumId' };
export type TrackId = string & { readonly [idBrand]: 'TrackId' };

const KODI_ID = /^k:(\d+)$/;

export function kodiAlbumId(albumid: number): AlbumId {
  return `k:${albumid}` as AlbumId;
}

export function kodiTrackId(songid: number): TrackId {
  return `k:${songid}` as TrackId;
}

/** The Kodi database id behind an id, or null if the entity is not a plain Kodi entity. */
export function kodiNumericId(id: AlbumId | TrackId): number | null {
  const match = KODI_ID.exec(id);
  return match ? Number(match[1]) : null;
}

export function parseAlbumId(raw: string): AlbumId | null {
  return KODI_ID.test(raw) ? (raw as AlbumId) : null;
}
```

`src/lib/library/types.ts`:
```ts
import type { ArtworkRef } from '../artwork/artwork';
import type { AlbumId, TrackId } from './ids';

export type AlbumSummary = {
  id: AlbumId;
  title: string;
  displayArtist: string;
  year?: number;
  artwork?: ArtworkRef;
  sortTitle: string;
  sortArtist: string;
};

export type Track = {
  id: TrackId;
  title: string;
  displayArtist: string;
  albumId: AlbumId;
  disc: number;
  trackNumber: number;
  duration: number;
  artwork?: ArtworkRef;
};

export type AlbumDetail = AlbumSummary & {
  isCompilation: boolean;
  tracks: Track[];
  totalDuration: number;
  discCount: number;
};
```

`src/lib/library/sort.ts`:
```ts
const LEADING_ARTICLES = ['the ', 'die ', 'der ', 'das '];

export function sortKey(value: string): string {
  let key = value
    .trim()
    .toLocaleLowerCase('de')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  for (const article of LEADING_ARTICLES) {
    if (key.startsWith(article) && key.length > article.length) {
      key = key.slice(article.length);
      break;
    }
  }
  return key;
}

export function indexLetter(key: string): string {
  const first = key.charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

export function compareKeys(a: string, b: string): number {
  return a.localeCompare(b, 'de');
}
```

`src/lib/library/mappers.ts`:
```ts
import { toArtworkRef } from '../artwork/artwork';
import type { KodiAlbum, KodiSong } from '../kodi/api/types';
import { kodiAlbumId, kodiTrackId } from './ids';
import { sortKey } from './sort';
import type { AlbumDetail, AlbumSummary, Track } from './types';

export function mapAlbumSummary(album: KodiAlbum): AlbumSummary {
  const title = album.title || album.label;
  const artist = album.displayartist ?? '';
  return {
    id: kodiAlbumId(album.albumid),
    title,
    displayArtist: artist,
    year: album.year > 0 ? album.year : undefined,
    artwork: toArtworkRef(album.thumbnail),
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
  };
}

export function mapTrack(song: KodiSong): Track {
  return {
    id: kodiTrackId(song.songid),
    title: song.title || song.label,
    displayArtist: song.displayartist ?? '',
    albumId: kodiAlbumId(song.albumid),
    disc: song.disc > 0 ? song.disc : 1,
    trackNumber: song.track,
    duration: song.duration,
    artwork: toArtworkRef(song.thumbnail),
  };
}

export function mapAlbumDetail(album: KodiAlbum, songs: readonly KodiSong[]): AlbumDetail {
  const tracks = songs
    .map(mapTrack)
    .sort(
      (a, b) => a.disc - b.disc || a.trackNumber - b.trackNumber || a.title.localeCompare(b.title, 'de'),
    );
  return {
    ...mapAlbumSummary(album),
    isCompilation: album.compilation,
    tracks,
    totalDuration: tracks.reduce((sum, track) => sum + track.duration, 0),
    discCount: tracks.reduce((max, track) => Math.max(max, track.disc), 1),
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/library/ids.test.ts tests/unit/library/sort.test.ts tests/unit/library/mappers.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing tests for the repository and album list**

`tests/unit/library/kodi-live-repository.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { kodiAlbumId, type AlbumId } from '../../../src/lib/library/ids';
import { KodiLiveRepository } from '../../../src/lib/library/kodi-live-repository';
import { AlbumNotFoundError } from '../../../src/lib/library/repository';
import { FakeRpc } from '../../helpers/fake-rpc';

const kodiAlbum = {
  albumid: 3,
  label: 'Arrival',
  title: 'Arrival',
  displayartist: 'ABBA',
  year: 1976,
  thumbnail: '',
  compilation: false,
};

describe('KodiLiveRepository', () => {
  it('maps all albums', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { albums: [kodiAlbum] });
    const albums = await new KodiLiveRepository(new KodiApi(rpc)).getAlbums();
    expect(albums).toHaveLength(1);
    expect(albums[0]!.id).toBe('k:3');
  });

  it('loads album details and songs in parallel', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetAlbumDetails', { albumdetails: kodiAlbum })
      .respond('AudioLibrary.GetSongs', {
        songs: [
          {
            songid: 10,
            label: 'Dancing Queen',
            title: 'Dancing Queen',
            displayartist: 'ABBA',
            albumid: 3,
            album: 'Arrival',
            track: 1,
            disc: 0,
            duration: 230,
            thumbnail: '',
          },
        ],
      });
    const detail = await new KodiLiveRepository(new KodiApi(rpc)).getAlbum(kodiAlbumId(3));
    expect(detail.title).toBe('Arrival');
    expect(detail.tracks.map((t) => t.id)).toEqual(['k:10']);
    expect(rpc.methods().sort()).toEqual(['AudioLibrary.GetAlbumDetails', 'AudioLibrary.GetSongs']);
  });

  it('rejects non-Kodi album ids with AlbumNotFoundError', async () => {
    const repo = new KodiLiveRepository(new KodiApi(new FakeRpc()));
    await expect(repo.getAlbum('c:abc' as AlbumId)).rejects.toBeInstanceOf(AlbumNotFoundError);
  });
});
```

`tests/unit/library/album-list.test.ts`:
```ts
import { describe, expect, it, vi } from 'vitest';
import { AlbumList } from '../../../src/lib/library/album-list.svelte';
import type { LibraryRepository } from '../../../src/lib/library/repository';
import type { AlbumSummary } from '../../../src/lib/library/types';

const albums = [{ id: 'k:1', title: 'A' }] as unknown as AlbumSummary[];

function repo(getAlbums: LibraryRepository['getAlbums']): LibraryRepository {
  return { getAlbums, getAlbum: vi.fn() };
}

describe('AlbumList', () => {
  it('loads once and caches', async () => {
    const getAlbums = vi.fn().mockResolvedValue(albums);
    const list = new AlbumList(repo(getAlbums));
    await Promise.all([list.ensureLoaded(), list.ensureLoaded()]);
    await list.ensureLoaded();
    expect(getAlbums).toHaveBeenCalledOnce();
    expect(list.items).toEqual(albums);
    expect(list.loading).toBe(false);
  });

  it('stores errors instead of rejecting and retries on the next ensureLoaded', async () => {
    const getAlbums = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(albums);
    const list = new AlbumList(repo(getAlbums));
    await expect(list.ensureLoaded()).resolves.toBeUndefined();
    expect(list.error?.message).toBe('down');
    expect(list.items).toBeNull();
    await list.ensureLoaded();
    expect(list.error).toBeNull();
    expect(list.items).toEqual(albums);
  });

  it('refresh() reloads even when cached', async () => {
    const getAlbums = vi.fn().mockResolvedValue(albums);
    const list = new AlbumList(repo(getAlbums));
    await list.ensureLoaded();
    await list.refresh();
    expect(getAlbums).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 6: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/library`
Expected: FAIL. The repository and album-list modules cannot be resolved.

- [ ] **Step 7: Implement the repository and album list**

`src/lib/library/repository.ts`:
```ts
import type { AlbumId } from './ids';
import type { AlbumDetail, AlbumSummary } from './types';

/** The seam between UI and library data. Phase 1: KodiLiveRepository; later: a local mirror. */
export interface LibraryRepository {
  getAlbums(): Promise<AlbumSummary[]>;
  getAlbum(id: AlbumId): Promise<AlbumDetail>;
}

export class AlbumNotFoundError extends Error {
  constructor(id: string) {
    super(`Album not found: ${id}`);
    this.name = 'AlbumNotFoundError';
  }
}
```

`src/lib/library/kodi-live-repository.ts`:
```ts
import type { KodiApi } from '../kodi/api/api';
import { kodiNumericId, type AlbumId } from './ids';
import { mapAlbumDetail, mapAlbumSummary } from './mappers';
import { AlbumNotFoundError, type LibraryRepository } from './repository';
import type { AlbumDetail, AlbumSummary } from './types';

type LibraryApi = Pick<KodiApi, 'getAlbums' | 'getAlbumDetails' | 'getAlbumSongs'>;

export class KodiLiveRepository implements LibraryRepository {
  readonly #api: LibraryApi;

  constructor(api: LibraryApi) {
    this.#api = api;
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return (await this.#api.getAlbums()).map(mapAlbumSummary);
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    const albumid = kodiNumericId(id);
    if (albumid === null) throw new AlbumNotFoundError(id);
    const [album, songs] = await Promise.all([
      this.#api.getAlbumDetails(albumid),
      this.#api.getAlbumSongs(albumid),
    ]);
    return mapAlbumDetail(album, songs);
  }
}
```

`src/lib/library/album-list.svelte.ts`:
```ts
import type { LibraryRepository } from './repository';
import type { AlbumSummary } from './types';

/** Session cache of all albums for the grid. Never rejects; failures land in `error`. */
export class AlbumList {
  items = $state<AlbumSummary[] | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #repo: LibraryRepository;
  #inflight: Promise<void> | null = null;

  constructor(repo: LibraryRepository) {
    this.#repo = repo;
  }

  ensureLoaded(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    if (this.items) return Promise.resolve();
    return this.refresh();
  }

  refresh(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    this.loading = true;
    this.#inflight = this.#repo
      .getAlbums()
      .then(
        (albums) => {
          this.items = albums;
          this.error = null;
        },
        (error: unknown) => {
          this.error = error instanceof Error ? error : new Error(String(error));
        },
      )
      .finally(() => {
        this.loading = false;
        this.#inflight = null;
      });
    return this.#inflight;
  }
}
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/library`
Expected: PASS.

- [ ] **Step 9: Record real Kodi 21 fixtures and test the mappers against them**

`scripts/record-fixtures.mjs`:
```js
// Record real Kodi 21 responses from the dockerized sample library into tests/fixtures/kodi/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { rpc, waitForKodi } from './kodi-rpc.mjs';

const OUT = 'tests/fixtures/kodi';
const ALBUM_PROPERTIES = ['title', 'displayartist', 'year', 'thumbnail', 'compilation'];
const SONG_PROPERTIES = ['title', 'displayartist', 'albumid', 'album', 'track', 'disc', 'duration', 'thumbnail'];

await waitForKodi();
mkdirSync(OUT, { recursive: true });

const albums = await rpc('AudioLibrary.GetAlbums', {
  properties: ALBUM_PROPERTIES,
  sort: { method: 'title', ignorearticle: true },
});
writeFileSync(`${OUT}/albums.json`, JSON.stringify(albums, null, 2) + '\n');

const multiDisc = albums.albums.find((/** @type {{title: string}} */ a) => a.title === 'Zwei Seiten');
if (!multiDisc) throw new Error('Sample album "Zwei Seiten" missing: run sample:generate + kodi:scan');
const songs = await rpc('AudioLibrary.GetSongs', {
  filter: { albumid: multiDisc.albumid },
  properties: SONG_PROPERTIES,
  sort: { method: 'track' },
});
writeFileSync(`${OUT}/songs-zwei-seiten.json`, JSON.stringify(songs, null, 2) + '\n');

console.log(`Recorded ${albums.albums.length} albums and ${songs.songs.length} songs into ${OUT}`);
```

Append to `mise.toml`:
```toml
[tasks."fixtures:record"]
description = "Record Kodi JSON-RPC responses from the sample library into tests/fixtures/kodi"
run = "node scripts/record-fixtures.mjs"
```

Run: `mise run kodi:up sample && mise run kodi:scan && mise run fixtures:record`
Expected: `Recorded N albums and 5 songs into tests/fixtures/kodi`.

`tests/unit/library/recorded-fixtures.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import albumsFixture from '../../fixtures/kodi/albums.json';
import songsFixture from '../../fixtures/kodi/songs-zwei-seiten.json';
import type { KodiAlbum, KodiSong } from '../../../src/lib/kodi/api/types';
import { mapAlbumDetail, mapAlbumSummary } from '../../../src/lib/library/mappers';

const albums = albumsFixture.albums as unknown as KodiAlbum[];
const songs = songsFixture.songs as unknown as KodiSong[];

describe('mappers against recorded Kodi 21 responses', () => {
  it('maps every album with a title and k: id', () => {
    const mapped = albums.map(mapAlbumSummary);
    expect(mapped.length).toBeGreaterThanOrEqual(9);
    for (const album of mapped) {
      expect(album.title).not.toBe('');
      expect(album.id).toMatch(/^k:\d+$/);
    }
  });

  it('flags the properly tagged compilation', () => {
    const kuschelrock = albums.find((a) => a.title === 'Kuschelrock 5');
    expect(kuschelrock?.compilation).toBe(true);
    expect(kuschelrock?.displayartist).toBe('Various Artists');
  });

  it('has no artwork for "Ohne Cover"', () => {
    const raw = albums.find((a) => a.title === 'Ohne Cover')!;
    expect(mapAlbumSummary(raw).artwork).toBeUndefined();
  });

  it('maps the multi-disc album in disc/track order', () => {
    const raw = albums.find((a) => a.title === 'Zwei Seiten')!;
    const detail = mapAlbumDetail(raw, songs);
    expect(detail.discCount).toBe(2);
    expect(detail.tracks.map((t) => t.title)).toEqual([
      'Erster Titel',
      'Zweiter Titel',
      'Dritter Titel',
      'Vierter Titel',
      'Fünfter Titel',
    ]);
  });
});
```

Add `"resolveJsonModule": true` to `compilerOptions` in `tsconfig.json`.

Run: `npx vitest run tests/unit/library`
Expected: PASS. If "Ohne Cover" unexpectedly has a thumbnail (Kodi may pick up a folder image) or a field differs from the hand-written types in Task 7, fix the **types/mappers** to match what Kodi 21 actually returns, not the fixture.

- [ ] **Step 10: Commit**

```bash
git add src/lib/library scripts/record-fixtures.mjs tests/fixtures tests/unit/library mise.toml tsconfig.json
git commit -m "feat(library): domain types, live Kodi repository and album list cache" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 10: Playback service

**Files:**
- Create: `src/lib/playback/playback-service.ts`, `src/lib/playback/volume-mode.ts`
- Test: `tests/unit/playback/playback-service.test.ts`

**Interfaces:**
- Consumes: `KodiApi` (Task 7), `Track`, `kodiNumericId` (Task 9).
- Produces:
  ```ts
  type VolumeMode = 'setvolume' | 'action';
  const DEFAULT_VOLUME_MODE: VolumeMode = 'setvolume';
  type RepeatMode = 'off' | 'all' | 'one';
  function nextRepeat(current: RepeatMode): RepeatMode;   // off → all → one → off
  class PlaybackService {
    constructor(api: KodiApi, options: { activePlayerId: () => number | null; volumeMode?: VolumeMode });
    playTracks(tracks: readonly Track[], startIndex?: number, options?: { shuffled?: boolean }): Promise<void>;
    togglePause(): Promise<void>; next(): Promise<void>; previous(): Promise<void>;
    seek(seconds: number): Promise<void>; setShuffle(on: boolean): Promise<void>;
    cycleRepeat(current: RepeatMode): Promise<void>;
    volumeUp(): Promise<void>; volumeDown(): Promise<void>; toggleMute(): Promise<void>;
  }
  ```
  Player commands are no-ops when no audio player is active.

- [ ] **Step 1: Write the failing tests**

`tests/unit/playback/playback-service.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { kodiAlbumId, kodiTrackId, type TrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import { nextRepeat, PlaybackService } from '../../../src/lib/playback/playback-service';
import { FakeRpc } from '../../helpers/fake-rpc';

function track(songid: number): Track {
  return {
    id: kodiTrackId(songid),
    title: `T${songid}`,
    displayArtist: 'X',
    albumId: kodiAlbumId(1),
    disc: 1,
    trackNumber: songid,
    duration: 60,
  };
}

function setup(activePlayerId: number | null = 0, volumeMode: 'setvolume' | 'action' = 'setvolume') {
  const rpc = new FakeRpc();
  for (const method of [
    'Playlist.Clear', 'Playlist.Add', 'Player.Open', 'Player.PlayPause', 'Player.GoTo', 'Player.Seek',
    'Player.SetShuffle', 'Player.SetRepeat', 'Application.SetVolume', 'Application.SetMute',
    'Input.ExecuteAction',
  ]) {
    rpc.respond(method, 'OK');
  }
  rpc.respond('Player.GetActivePlayers', [{ playerid: 5, playertype: 'internal', type: 'audio' }]);
  const service = new PlaybackService(new KodiApi(rpc), {
    activePlayerId: () => activePlayerId,
    volumeMode,
  });
  return { rpc, service };
}

describe('PlaybackService.playTracks', () => {
  it('clears the audio playlist, adds songs by songid and opens at the start index', async () => {
    const { rpc, service } = setup();
    await service.playTracks([track(1), track(2), track(3)], 2);
    expect(rpc.calls).toEqual([
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
      { method: 'Playlist.Add', params: { playlistid: 0, item: [{ songid: 1 }, { songid: 2 }, { songid: 3 }] } },
      { method: 'Player.Open', params: { item: { playlistid: 0, position: 2 } } },
    ]);
  });

  it('opens shuffled when asked', async () => {
    const { rpc, service } = setup();
    await service.playTracks([track(1)], 0, { shuffled: true });
    expect(rpc.calls.at(-1)).toEqual({
      method: 'Player.Open',
      params: { item: { playlistid: 0, position: 0 }, options: { shuffled: true } },
    });
  });

  it('clamps the start index', async () => {
    const { rpc, service } = setup();
    await service.playTracks([track(1), track(2)], 9);
    expect(rpc.calls.at(-1)!.params).toEqual({ item: { playlistid: 0, position: 1 } });
  });

  it('does nothing for an empty list', async () => {
    const { rpc, service } = setup();
    await service.playTracks([]);
    expect(rpc.calls).toEqual([]);
  });

  it('refuses tracks that are not Kodi songs', async () => {
    const { rpc, service } = setup();
    const foreign = { ...track(1), id: 'c:x' as TrackId };
    await expect(service.playTracks([foreign])).rejects.toThrow(/not playable/);
    expect(rpc.calls).toEqual([]);
  });
});

describe('PlaybackService player commands', () => {
  it('uses the cached active player id', async () => {
    const { rpc, service } = setup(0);
    await service.togglePause();
    await service.next();
    await service.previous();
    await service.seek(90);
    await service.setShuffle(true);
    expect(rpc.methods()).toEqual([
      'Player.PlayPause', 'Player.GoTo', 'Player.GoTo', 'Player.Seek', 'Player.SetShuffle',
    ]);
    expect(rpc.calls[1]!.params).toEqual({ playerid: 0, to: 'next' });
    expect(rpc.calls[2]!.params).toEqual({ playerid: 0, to: 'previous' });
  });

  it('asks Kodi for the active player when none is cached', async () => {
    const { rpc, service } = setup(null);
    await service.togglePause();
    expect(rpc.calls).toEqual([
      { method: 'Player.GetActivePlayers' },
      { method: 'Player.PlayPause', params: { playerid: 5 } },
    ]);
  });

  it('is a no-op when no audio player is active', async () => {
    const { rpc, service } = setup(null);
    rpc.respond('Player.GetActivePlayers', []);
    await service.togglePause();
    expect(rpc.methods()).toEqual(['Player.GetActivePlayers']);
  });

  it('cycles repeat off → all → one → off', async () => {
    expect([nextRepeat('off'), nextRepeat('all'), nextRepeat('one')]).toEqual(['all', 'one', 'off']);
    const { rpc, service } = setup(0);
    await service.cycleRepeat('all');
    expect(rpc.calls[0]).toEqual({ method: 'Player.SetRepeat', params: { playerid: 0, repeat: 'one' } });
  });
});

describe('PlaybackService volume', () => {
  it('uses Application.SetVolume/SetMute in setvolume mode', async () => {
    const { rpc, service } = setup(0, 'setvolume');
    await service.volumeUp();
    await service.volumeDown();
    await service.toggleMute();
    expect(rpc.calls).toEqual([
      { method: 'Application.SetVolume', params: { volume: 'increment' } },
      { method: 'Application.SetVolume', params: { volume: 'decrement' } },
      { method: 'Application.SetMute', params: { mute: 'toggle' } },
    ]);
  });

  it('uses Input.ExecuteAction in action mode (CEC fallback)', async () => {
    const { rpc, service } = setup(0, 'action');
    await service.volumeUp();
    await service.volumeDown();
    await service.toggleMute();
    expect(rpc.calls.map((c) => c.params)).toEqual([
      { action: 'volumeup' },
      { action: 'volumedown' },
      { action: 'mute' },
    ]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/playback`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/playback/volume-mode.ts`:
```ts
/**
 * How volume commands reach the AVR. Kodi forwards volume to the AVR via HDMI-CEC.
 * 'setvolume' uses Application.SetVolume/SetMute. If on the real Pi that only changes Kodi's
 * internal mixer, switch this to 'action' (Input.ExecuteAction volumeup/volumedown/mute,
 * which the CEC adapter intercepts). See docs/deploy.md, "Verification on the Pi".
 */
export type VolumeMode = 'setvolume' | 'action';

export const DEFAULT_VOLUME_MODE: VolumeMode = 'setvolume';
```

`src/lib/playback/playback-service.ts`:
```ts
import type { KodiApi } from '../kodi/api/api';
import { kodiNumericId } from '../library/ids';
import type { Track } from '../library/types';
import { DEFAULT_VOLUME_MODE, type VolumeMode } from './volume-mode';

export type RepeatMode = 'off' | 'all' | 'one';

export function nextRepeat(current: RepeatMode): RepeatMode {
  if (current === 'off') return 'all';
  if (current === 'all') return 'one';
  return 'off';
}

export class PlaybackService {
  readonly #api: KodiApi;
  readonly #activePlayerId: () => number | null;
  readonly #volumeMode: VolumeMode;

  constructor(
    api: KodiApi,
    options: { activePlayerId: () => number | null; volumeMode?: VolumeMode },
  ) {
    this.#api = api;
    this.#activePlayerId = options.activePlayerId;
    this.#volumeMode = options.volumeMode ?? DEFAULT_VOLUME_MODE;
  }

  async playTracks(
    tracks: readonly Track[],
    startIndex = 0,
    options: { shuffled?: boolean } = {},
  ): Promise<void> {
    if (tracks.length === 0) return;
    const songids = tracks.map((track) => {
      const songid = kodiNumericId(track.id);
      if (songid === null) throw new Error(`Track ${track.id} is not playable via Kodi`);
      return songid;
    });
    const position = Math.min(Math.max(0, startIndex), tracks.length - 1);
    await this.#api.playlistClear();
    await this.#api.playlistAddSongs(songids);
    await this.#api.openPlaylist(position, options.shuffled ?? false);
  }

  togglePause(): Promise<void> {
    return this.#withPlayer((id) => this.#api.playPause(id));
  }

  next(): Promise<void> {
    return this.#withPlayer((id) => this.#api.goTo(id, 'next'));
  }

  previous(): Promise<void> {
    return this.#withPlayer((id) => this.#api.goTo(id, 'previous'));
  }

  seek(seconds: number): Promise<void> {
    return this.#withPlayer((id) => this.#api.seek(id, seconds));
  }

  setShuffle(on: boolean): Promise<void> {
    return this.#withPlayer((id) => this.#api.setShuffle(id, on));
  }

  cycleRepeat(current: RepeatMode): Promise<void> {
    return this.#withPlayer((id) => this.#api.setRepeat(id, nextRepeat(current)));
  }

  async volumeUp(): Promise<void> {
    if (this.#volumeMode === 'action') await this.#api.executeAction('volumeup');
    else await this.#api.setVolume('increment');
  }

  async volumeDown(): Promise<void> {
    if (this.#volumeMode === 'action') await this.#api.executeAction('volumedown');
    else await this.#api.setVolume('decrement');
  }

  async toggleMute(): Promise<void> {
    if (this.#volumeMode === 'action') await this.#api.executeAction('mute');
    else await this.#api.setMute('toggle');
  }

  async #withPlayer(command: (playerid: number) => Promise<unknown>): Promise<void> {
    let playerid = this.#activePlayerId();
    if (playerid === null) {
      const players = await this.#api.getActivePlayers();
      playerid = players.find((player) => player.type === 'audio')?.playerid ?? null;
    }
    if (playerid !== null) await command(playerid);
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/playback`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/playback tests/unit/playback
git commit -m "feat(playback): track-list based playback service with CEC volume fallback" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Player state store

**Files:**
- Create: `src/lib/player/position.ts`, `src/lib/player/now-playing.ts`, `src/lib/player/player-store.svelte.ts`
- Test: `tests/unit/player/position.test.ts`, `tests/unit/player/player-store.test.ts`

**Interfaces:**
- Consumes: `KodiApi`, `fromKodiTime`, `KodiPlayerItem` (Task 7), ids (Task 9), `toArtworkRef`, `ArtworkRef` (Task 8), `RepeatMode` (Task 10).
- Produces:
  ```ts
  type PositionClock = { base: number; at: number; playing: boolean; duration: number }; // seconds, ms timestamp
  function positionAt(clock: PositionClock, nowMs: number): number;
  type NowPlaying = { trackId: TrackId | null; title: string; artist: string; album: string; albumId: AlbumId | null; artwork?: ArtworkRef };
  function mapNowPlaying(item: KodiPlayerItem): NowPlaying;
  const RESYNC_INTERVAL_MS = 15_000; const POLL_INTERVAL_MS = 2_000;
  class PlayerStore {   // all fields $state
    playerId: number | null; item: NowPlaying | null; playing: boolean; clock: PositionClock;
    shuffled: boolean; repeat: RepeatMode; muted: boolean; volume: number;
    constructor(api: KodiApi);
    start(): () => void;            // subscribe to notifications + 15 s resync; returns stop
    resync(): Promise<void>;        // coalesces concurrent calls
    setPolling(enabled: boolean): void;  // HTTP mode: resync every 2 s while visible
  }
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/player/position.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { positionAt } from '../../../src/lib/player/position';

describe('positionAt', () => {
  it('advances with wall-clock time while playing', () => {
    expect(positionAt({ base: 10, at: 1000, playing: true, duration: 100 }, 3500)).toBe(12.5);
  });

  it('stays put while paused', () => {
    expect(positionAt({ base: 10, at: 1000, playing: false, duration: 100 }, 9000)).toBe(10);
  });

  it('clamps to [0, duration]', () => {
    expect(positionAt({ base: 99, at: 0, playing: true, duration: 100 }, 5000)).toBe(100);
    expect(positionAt({ base: -1, at: 0, playing: false, duration: 100 }, 0)).toBe(0);
  });

  it('does not clamp when the duration is unknown', () => {
    expect(positionAt({ base: 5, at: 0, playing: true, duration: 0 }, 2000)).toBe(7);
  });
});
```

`tests/unit/player/player-store.test.ts`:
```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  PlayerStore,
  POLL_INTERVAL_MS,
  RESYNC_INTERVAL_MS,
} from '../../../src/lib/player/player-store.svelte';
import { positionAt } from '../../../src/lib/player/position';
import { FakeRpc } from '../../helpers/fake-rpc';

const t = (minutes: number, seconds: number) => ({ hours: 0, minutes, seconds, milliseconds: 0 });

function kodiPlaying(rpc: FakeRpc, properties: Record<string, unknown> = {}) {
  rpc.respond('Player.GetActivePlayers', [{ playerid: 0, playertype: 'internal', type: 'audio' }]);
  rpc.respond('Application.GetProperties', { volume: 80, muted: false });
  rpc.respond('Player.GetItem', {
    item: {
      id: 42,
      type: 'song',
      label: 'Dancing Queen',
      title: 'Dancing Queen',
      displayartist: 'ABBA',
      album: 'Arrival',
      albumid: 7,
      duration: 230,
      thumbnail: 'image://cover/',
    },
  });
  rpc.respond('Player.GetProperties', {
    speed: 1,
    time: t(1, 0),
    totaltime: t(3, 50),
    position: 0,
    shuffled: false,
    repeat: 'off',
    playlistid: 0,
    ...properties,
  });
}

function kodiIdle(rpc: FakeRpc) {
  rpc.respond('Player.GetActivePlayers', []);
  rpc.respond('Application.GetProperties', { volume: 80, muted: true });
}

describe('PlayerStore', () => {
  let rpc: FakeRpc;
  let store: PlayerStore;
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    rpc = new FakeRpc();
    store = new PlayerStore(new KodiApi(rpc));
    stop = store.start();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('resync() populates item, state, clock and volume', async () => {
    kodiPlaying(rpc);
    await store.resync();
    expect(store.playerId).toBe(0);
    expect(store.item).toEqual({
      trackId: 'k:42',
      title: 'Dancing Queen',
      artist: 'ABBA',
      album: 'Arrival',
      albumId: 'k:7',
      artwork: 'image://cover/',
    });
    expect(store.playing).toBe(true);
    expect(store.clock).toEqual({ base: 60, at: 1_000_000, playing: true, duration: 230 });
    expect(store.volume).toBe(80);
  });

  it('resync() clears state when nothing plays', async () => {
    kodiPlaying(rpc);
    await store.resync();
    kodiIdle(rpc);
    await store.resync();
    expect(store.item).toBeNull();
    expect(store.playerId).toBeNull();
    expect(store.playing).toBe(false);
    expect(store.muted).toBe(true);
  });

  it('coalesces concurrent resyncs into at most one follow-up', async () => {
    kodiPlaying(rpc);
    await Promise.all([store.resync(), store.resync(), store.resync()]);
    expect(rpc.methods().filter((m) => m === 'Player.GetActivePlayers')).toHaveLength(2);
  });

  it('OnPause freezes the clock immediately', async () => {
    kodiPlaying(rpc);
    await store.resync();
    vi.advanceTimersByTime(5000);
    kodiPlaying(rpc, { speed: 0, time: t(1, 5) });
    rpc.emit('Player.OnPause', { item: { id: 42, type: 'song' }, player: { playerid: 0, speed: 0 } });
    expect(store.playing).toBe(false);
    expect(positionAt(store.clock, Date.now() + 60_000)).toBe(65);
  });

  it('OnSeek moves the clock base', async () => {
    kodiPlaying(rpc);
    await store.resync();
    rpc.emit('Player.OnSeek', {
      item: { id: 42, type: 'song' },
      player: { playerid: 0, speed: 1, time: t(2, 0), seekoffset: t(1, 0) },
    });
    expect(store.clock.base).toBe(120);
    expect(store.clock.at).toBe(Date.now());
  });

  it('OnPlay triggers a resync', async () => {
    kodiPlaying(rpc);
    rpc.emit('Player.OnPlay', { item: { id: 42, type: 'song' }, player: { playerid: 0, speed: 1 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.item?.title).toBe('Dancing Queen');
  });

  it('OnStop clears the item', async () => {
    kodiPlaying(rpc);
    await store.resync();
    rpc.emit('Player.OnStop', { end: true, item: { id: 42, type: 'song' } });
    expect(store.item).toBeNull();
    expect(store.playing).toBe(false);
  });

  it('OnPropertyChanged updates shuffle and repeat', () => {
    rpc.emit('Player.OnPropertyChanged', { player: { playerid: 0 }, property: { shuffled: true } });
    rpc.emit('Player.OnPropertyChanged', { player: { playerid: 0 }, property: { repeat: 'all' } });
    expect(store.shuffled).toBe(true);
    expect(store.repeat).toBe('all');
  });

  it('Application.OnVolumeChanged updates volume and mute', () => {
    rpc.emit('Application.OnVolumeChanged', { volume: 30, muted: true });
    expect(store.volume).toBe(30);
    expect(store.muted).toBe(true);
  });

  it('resyncs periodically', async () => {
    kodiIdle(rpc);
    await vi.advanceTimersByTimeAsync(RESYNC_INTERVAL_MS);
    expect(rpc.methods()).toContain('Player.GetActivePlayers');
  });

  it('polls every 2 s when polling is enabled, and stops when disabled', async () => {
    kodiIdle(rpc);
    store.setPolling(true);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    const polled = rpc.methods().filter((m) => m === 'Player.GetActivePlayers').length;
    expect(polled).toBe(3);
    store.setPolling(false);
    rpc.reset();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(rpc.methods()).toEqual([]);
  });

  it('maps non-song items without a track id', async () => {
    kodiPlaying(rpc);
    rpc.respond('Player.GetItem', { item: { type: 'unknown', label: 'Radio Stream' } });
    await store.resync();
    expect(store.item).toMatchObject({ trackId: null, title: 'Radio Stream', albumId: null });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/player`
Expected: FAIL, because the modules cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/player/position.ts`:
```ts
/** Player position anchored at a wall-clock timestamp; extrapolated locally between events. */
export type PositionClock = {
  /** position in seconds at `at` */
  base: number;
  /** Date.now() when base was measured */
  at: number;
  playing: boolean;
  /** seconds; 0 if unknown */
  duration: number;
};

export function positionAt(clock: PositionClock, nowMs: number): number {
  const raw = clock.playing ? clock.base + (nowMs - clock.at) / 1000 : clock.base;
  const clamped = clock.duration > 0 ? Math.min(raw, clock.duration) : raw;
  return Math.max(0, clamped);
}
```

`src/lib/player/now-playing.ts`:
```ts
import { toArtworkRef, type ArtworkRef } from '../artwork/artwork';
import type { KodiPlayerItem } from '../kodi/api/types';
import { kodiAlbumId, kodiTrackId, type AlbumId, type TrackId } from '../library/ids';

export type NowPlaying = {
  trackId: TrackId | null;
  title: string;
  artist: string;
  album: string;
  albumId: AlbumId | null;
  artwork?: ArtworkRef;
};

export function mapNowPlaying(item: KodiPlayerItem): NowPlaying {
  return {
    trackId: item.type === 'song' && item.id !== undefined ? kodiTrackId(item.id) : null,
    title: item.title || item.label,
    artist: item.displayartist || (item.artist ?? []).join(', '),
    album: item.album ?? '',
    albumId: item.albumid ? kodiAlbumId(item.albumid) : null,
    artwork: toArtworkRef(item.thumbnail),
  };
}
```

`src/lib/player/player-store.svelte.ts`:
```ts
import type { KodiApi } from '../kodi/api/api';
import { fromKodiTime } from '../kodi/api/types';
import type { RepeatMode } from '../playback/playback-service';
import { mapNowPlaying, type NowPlaying } from './now-playing';
import { positionAt, type PositionClock } from './position';

export const RESYNC_INTERVAL_MS = 15_000;
export const POLL_INTERVAL_MS = 2_000;

const IDLE_CLOCK: PositionClock = { base: 0, at: 0, playing: false, duration: 0 };

function logBackground(error: unknown): void {
  console.warn('Player resync failed', error);
}

export class PlayerStore {
  playerId = $state<number | null>(null);
  item = $state<NowPlaying | null>(null);
  playing = $state(false);
  clock = $state<PositionClock>(IDLE_CLOCK);
  shuffled = $state(false);
  repeat = $state<RepeatMode>('off');
  muted = $state(false);
  volume = $state(100);

  readonly #api: KodiApi;
  #resyncing: Promise<void> | null = null;
  #again = false;
  #pollTimer: ReturnType<typeof setInterval> | undefined;

  constructor(api: KodiApi) {
    this.#api = api;
  }

  start(): () => void {
    const api = this.#api;
    const unsubscribe = [
      api.on('Player.OnPlay', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnResume', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnAVStart', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnPause', (data) => this.#onPause(data.player.playerid)),
      api.on('Player.OnStop', () => this.#clear()),
      api.on('Player.OnSeek', (data) => {
        this.clock = { ...this.clock, base: fromKodiTime(data.player.time), at: Date.now() };
      }),
      api.on('Player.OnPropertyChanged', (data) => {
        if (data.property.shuffled !== undefined) this.shuffled = data.property.shuffled;
        if (data.property.repeat !== undefined) this.repeat = data.property.repeat;
      }),
      api.on('Application.OnVolumeChanged', (data) => {
        this.volume = data.volume;
        this.muted = data.muted;
      }),
    ];
    const interval = setInterval(() => this.#background(), RESYNC_INTERVAL_MS);
    return () => {
      for (const off of unsubscribe) off();
      clearInterval(interval);
      this.setPolling(false);
    };
  }

  setPolling(enabled: boolean): void {
    clearInterval(this.#pollTimer);
    this.#pollTimer = undefined;
    if (!enabled) return;
    this.#pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        this.#background();
      }
    }, POLL_INTERVAL_MS);
  }

  resync(): Promise<void> {
    if (this.#resyncing) {
      this.#again = true;
      return this.#resyncing;
    }
    this.#resyncing = (async () => {
      do {
        this.#again = false;
        await this.#doResync();
      } while (this.#again);
    })().finally(() => {
      this.#resyncing = null;
    });
    return this.#resyncing;
  }

  async #doResync(): Promise<void> {
    const [players, app] = await Promise.all([
      this.#api.getActivePlayers(),
      this.#api.getApplicationProperties(),
    ]);
    this.volume = app.volume;
    this.muted = app.muted;
    const audio = players.find((player) => player.type === 'audio');
    if (!audio) {
      this.#clear();
      return;
    }
    const [item, properties] = await Promise.all([
      this.#api.getPlayerItem(audio.playerid),
      this.#api.getPlayerProperties(audio.playerid),
    ]);
    const playing = properties.speed !== 0;
    this.playerId = audio.playerid;
    this.item = mapNowPlaying(item);
    this.playing = playing;
    this.shuffled = properties.shuffled;
    this.repeat = properties.repeat;
    this.clock = {
      base: fromKodiTime(properties.time),
      at: Date.now(),
      playing,
      duration: fromKodiTime(properties.totaltime) || item.duration || 0,
    };
  }

  #onPlaying(playerid: number, speed: number): void {
    const now = Date.now();
    this.playerId = playerid;
    this.playing = speed !== 0;
    this.clock = { ...this.clock, base: positionAt(this.clock, now), at: now, playing: this.playing };
    this.#background();
  }

  #onPause(playerid: number): void {
    const now = Date.now();
    this.playerId = playerid;
    this.playing = false;
    this.clock = { ...this.clock, base: positionAt(this.clock, now), at: now, playing: false };
    this.#background();
  }

  #clear(): void {
    this.playerId = null;
    this.item = null;
    this.playing = false;
    this.clock = IDLE_CLOCK;
  }

  #background(): void {
    void this.resync().catch(logBackground);
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/player`
Expected: PASS. Two notes on the tests. In "OnPause freezes the clock", the clock base becomes 65 s, because playback advanced 5 s from 60 s. The background resync sees `time: 1:05`, `speed: 0` and keeps it at 65. In "coalesces", the first call runs once and the 2nd and 3rd calls set `#again`, which produces exactly one more run, so `Player.GetActivePlayers` is called 2 times.

- [ ] **Step 5: Commit**

```bash
git add src/lib/player tests/unit/player
git commit -m "feat(player): event-driven player store with local position clock" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Library maintenance store (scan / clean)

**Files:**
- Create: `src/lib/library/maintenance.svelte.ts`
- Test: `tests/unit/library/maintenance.test.ts`

**Interfaces:**
- Consumes: `KodiApi` (Task 7).
- Produces:
  ```ts
  type MaintenanceStatus = 'idle' | 'scanning' | 'cleaning';
  class LibraryMaintenanceStore {
    status: MaintenanceStatus;  // $state
    readonly busy: boolean;     // status !== 'idle'
    constructor(api: KodiApi);
    start(): () => void;                       // subscribe to AudioLibrary.OnScan*/OnClean*
    onJobFinished(listener: () => void): () => void;
    resync(): Promise<void>;                   // reads Library.IsScanningMusic
    startScan(): Promise<void>; startClean(): Promise<void>;  // no-op while busy; reject on RPC error
  }
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/library/maintenance.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { LibraryMaintenanceStore } from '../../../src/lib/library/maintenance.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';

describe('LibraryMaintenanceStore', () => {
  let rpc: FakeRpc;
  let store: LibraryMaintenanceStore;
  let finished: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    rpc = new FakeRpc().respond('AudioLibrary.Scan', 'OK').respond('AudioLibrary.Clean', 'OK');
    store = new LibraryMaintenanceStore(new KodiApi(rpc));
    store.start();
    finished = vi.fn();
    store.onJobFinished(finished);
  });

  it('follows scan notifications, including jobs started elsewhere', () => {
    rpc.emit('AudioLibrary.OnScanStarted', null);
    expect(store.status).toBe('scanning');
    expect(store.busy).toBe(true);
    rpc.emit('AudioLibrary.OnScanFinished', null);
    expect(store.status).toBe('idle');
    expect(finished).toHaveBeenCalledOnce();
  });

  it('follows clean notifications', () => {
    rpc.emit('AudioLibrary.OnCleanStarted', null);
    expect(store.status).toBe('cleaning');
    rpc.emit('AudioLibrary.OnCleanFinished', null);
    expect(store.status).toBe('idle');
    expect(finished).toHaveBeenCalledOnce();
  });

  it('startScan() sets scanning optimistically and calls AudioLibrary.Scan', async () => {
    await store.startScan();
    expect(store.status).toBe('scanning');
    expect(rpc.methods()).toEqual(['AudioLibrary.Scan']);
  });

  it('startClean() is ignored while a job runs', async () => {
    await store.startScan();
    await store.startClean();
    expect(rpc.methods()).toEqual(['AudioLibrary.Scan']);
  });

  it('reverts to idle and rethrows when the request fails', async () => {
    rpc.respond('AudioLibrary.Clean', () => {
      throw new Error('denied');
    });
    await expect(store.startClean()).rejects.toThrow('denied');
    expect(store.status).toBe('idle');
  });

  it('resync() detects a running scan', async () => {
    rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': true });
    await store.resync();
    expect(store.status).toBe('scanning');
  });

  it('resync() ends a scan that finished while disconnected and notifies', async () => {
    rpc.emit('AudioLibrary.OnScanStarted', null);
    rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
    await store.resync();
    expect(store.status).toBe('idle');
    expect(finished).toHaveBeenCalledOnce();
  });

  it('resync() keeps a known clean (Kodi has no info boolean for it)', async () => {
    rpc.emit('AudioLibrary.OnCleanStarted', null);
    rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
    await store.resync();
    expect(store.status).toBe('cleaning');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/library/maintenance.test.ts`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/library/maintenance.svelte.ts`:
```ts
import type { KodiApi } from '../kodi/api/api';

export type MaintenanceStatus = 'idle' | 'scanning' | 'cleaning';

type MaintenanceApi = Pick<KodiApi, 'on' | 'isScanningMusic' | 'scanAudioLibrary' | 'cleanAudioLibrary'>;

/**
 * Tracks Kodi's music library scan/clean jobs, including ones started from the TV or another device.
 * Kodi exposes Library.IsScanningMusic but nothing for clean, so a clean that started before we
 * connected only becomes visible when its OnCleanFinished arrives (acceptable, see spec §3).
 */
export class LibraryMaintenanceStore {
  status = $state<MaintenanceStatus>('idle');

  readonly #api: MaintenanceApi;
  readonly #listeners = new Set<() => void>();

  constructor(api: MaintenanceApi) {
    this.#api = api;
  }

  get busy(): boolean {
    return this.status !== 'idle';
  }

  start(): () => void {
    const unsubscribe = [
      this.#api.on('AudioLibrary.OnScanStarted', () => (this.status = 'scanning')),
      this.#api.on('AudioLibrary.OnCleanStarted', () => (this.status = 'cleaning')),
      this.#api.on('AudioLibrary.OnScanFinished', () => this.#finished()),
      this.#api.on('AudioLibrary.OnCleanFinished', () => this.#finished()),
    ];
    return () => {
      for (const off of unsubscribe) off();
    };
  }

  onJobFinished(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async resync(): Promise<void> {
    const scanning = await this.#api.isScanningMusic();
    if (scanning) this.status = 'scanning';
    else if (this.status === 'scanning') this.#finished();
  }

  startScan(): Promise<void> {
    return this.#run('scanning', () => this.#api.scanAudioLibrary());
  }

  startClean(): Promise<void> {
    return this.#run('cleaning', () => this.#api.cleanAudioLibrary());
  }

  async #run(status: MaintenanceStatus, request: () => Promise<unknown>): Promise<void> {
    if (this.busy) return;
    this.status = status;
    try {
      await request();
    } catch (error) {
      this.status = 'idle';
      throw error;
    }
  }

  #finished(): void {
    this.status = 'idle';
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Maintenance listener failed', error);
      }
    }
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/library/maintenance.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/library/maintenance.svelte.ts tests/unit/library/maintenance.test.ts
git commit -m "feat(library): scan/clean maintenance store driven by Kodi notifications" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Internationalization (Paraglide, de + en)

**Files:**
- Create: `project.inlang/settings.json`, `messages/de.json`, `messages/en.json`, `src/lib/i18n/index.ts`
- Modify: `vite.config.ts` (add the Paraglide plugin), `tests/setup.ts` (force `de` in tests)
- Test: `tests/unit/i18n/i18n.test.ts`

**Interfaces:**
- Produces (`src/lib/i18n/index.ts`): `m` (message functions; **all keys listed below exist from this task on**), `type LanguageChoice = 'auto' | 'de' | 'en'`, `LOCALE_STORAGE_KEY = 'mc.locale'`, `currentLanguageChoice(storage)`, `chooseLanguage(choice)`, `getLocale()`, `trackCount(n)`.

- [ ] **Step 1: Install Paraglide and create the project files**

Run: `npm install -D @inlang/paraglide-js`

`project.inlang/settings.json`:
```json
{
  "$schema": "https://inlang.com/schema/project-settings",
  "baseLocale": "de",
  "locales": ["de", "en"],
  "modules": ["https://cdn.jsdelivr.net/npm/@inlang/plugin-message-format@4/dist/index.js"],
  "plugin.inlang.messageFormat": {
    "pathPattern": "./messages/{locale}.json"
  }
}
```

`messages/de.json`:
```json
{
  "$schema": "https://inlang.com/schema/inlang-message-format",
  "app_name": "Musik",
  "nav_albums": "Alben",
  "nav_settings": "Einstellungen",
  "albums_title": "Alben",
  "albums_sort_label": "Sortieren nach",
  "albums_sort_title": "Titel",
  "albums_sort_artist": "Interpret",
  "albums_empty_title": "Keine Alben gefunden",
  "albums_empty_body": "Die Musikbibliothek in Kodi ist leer. Unter Einstellungen kannst du die Bibliothek aktualisieren.",
  "albums_load_error": "Die Alben konnten nicht geladen werden.",
  "retry": "Erneut versuchen",
  "back": "Zurück",
  "close": "Schließen",
  "album_play": "Abspielen",
  "album_shuffle": "Zufällig",
  "album_track_count_one": "1 Titel",
  "album_track_count_other": "{count} Titel",
  "album_disc": "CD {number}",
  "album_load_error": "Das Album konnte nicht geladen werden.",
  "now_playing": "Läuft gerade",
  "nothing_playing": "Gerade läuft nichts.",
  "player_play": "Abspielen",
  "player_pause": "Pause",
  "player_next": "Nächster Titel",
  "player_previous": "Vorheriger Titel",
  "player_shuffle": "Zufallswiedergabe",
  "player_repeat_off": "Wiederholen: aus",
  "player_repeat_all": "Wiederholen: alle",
  "player_repeat_one": "Wiederholen: einen",
  "player_volume_up": "Lauter",
  "player_volume_down": "Leiser",
  "player_mute": "Stumm",
  "player_seek": "Position",
  "toast_playback_failed": "Wiedergabe fehlgeschlagen",
  "toast_action_failed": "Aktion fehlgeschlagen",
  "connection_reconnecting": "Verbindung zu Kodi wird hergestellt …",
  "offline_title": "Keine Verbindung zu Kodi",
  "offline_body": "Prüfe, ob Kodi läuft und ob unter Einstellungen → Dienste → Steuerung „Steuerung durch Anwendungen auf anderen Systemen zulassen“ aktiviert ist.",
  "offline_open_settings": "Einstellungen öffnen",
  "settings_title": "Einstellungen",
  "settings_connection": "Verbindung",
  "settings_host": "Kodi-Adresse",
  "settings_host_hint": "Leer lassen, um den Server dieser Seite zu verwenden.",
  "settings_http_port": "HTTP-Port",
  "settings_ws_port": "WebSocket-Port",
  "settings_invalid_port": "Bitte einen Port zwischen 1 und 65535 eingeben.",
  "settings_save": "Speichern und neu verbinden",
  "settings_test": "Verbindung testen",
  "settings_testing": "Wird getestet …",
  "settings_test_ok": "Verbunden mit {version}",
  "settings_test_failed": "Keine Verbindung: {error}",
  "settings_mode": "Verbindungsart",
  "settings_mode_websocket": "WebSocket (live)",
  "settings_mode_http": "HTTP (Abfrage alle 2 s)",
  "settings_mode_http_hint": "Für Live-Updates in Kodi unter Einstellungen → Dienste → Steuerung „Steuerung durch Anwendungen auf anderen Systemen zulassen“ aktivieren.",
  "settings_mode_none": "Nicht verbunden",
  "settings_library": "Bibliothek",
  "settings_scan": "Bibliothek aktualisieren",
  "settings_clean": "Bibliothek bereinigen",
  "settings_clean_confirm": "Einträge für nicht mehr vorhandene Dateien werden aus der Bibliothek entfernt. Fortfahren?",
  "settings_scanning": "Wird aktualisiert …",
  "settings_cleaning": "Wird bereinigt …",
  "settings_language": "Sprache",
  "settings_language_auto": "Automatisch",
  "settings_about": "Info",
  "settings_app_version": "App-Version",
  "settings_kodi_version": "Kodi-Version"
}
```

`messages/en.json`:
```json
{
  "$schema": "https://inlang.com/schema/inlang-message-format",
  "app_name": "Music",
  "nav_albums": "Albums",
  "nav_settings": "Settings",
  "albums_title": "Albums",
  "albums_sort_label": "Sort by",
  "albums_sort_title": "Title",
  "albums_sort_artist": "Artist",
  "albums_empty_title": "No albums found",
  "albums_empty_body": "Kodi's music library is empty. You can update the library in Settings.",
  "albums_load_error": "Albums could not be loaded.",
  "retry": "Try again",
  "back": "Back",
  "close": "Close",
  "album_play": "Play",
  "album_shuffle": "Shuffle",
  "album_track_count_one": "1 track",
  "album_track_count_other": "{count} tracks",
  "album_disc": "Disc {number}",
  "album_load_error": "The album could not be loaded.",
  "now_playing": "Now playing",
  "nothing_playing": "Nothing is playing.",
  "player_play": "Play",
  "player_pause": "Pause",
  "player_next": "Next track",
  "player_previous": "Previous track",
  "player_shuffle": "Shuffle",
  "player_repeat_off": "Repeat: off",
  "player_repeat_all": "Repeat: all",
  "player_repeat_one": "Repeat: one",
  "player_volume_up": "Volume up",
  "player_volume_down": "Volume down",
  "player_mute": "Mute",
  "player_seek": "Position",
  "toast_playback_failed": "Playback failed",
  "toast_action_failed": "Action failed",
  "connection_reconnecting": "Connecting to Kodi …",
  "offline_title": "Can't reach Kodi",
  "offline_body": "Check that Kodi is running and that Settings → Services → Control → \"Allow remote control from applications on other systems\" is enabled.",
  "offline_open_settings": "Open settings",
  "settings_title": "Settings",
  "settings_connection": "Connection",
  "settings_host": "Kodi address",
  "settings_host_hint": "Leave empty to use this page's server.",
  "settings_http_port": "HTTP port",
  "settings_ws_port": "WebSocket port",
  "settings_invalid_port": "Please enter a port between 1 and 65535.",
  "settings_save": "Save and reconnect",
  "settings_test": "Test connection",
  "settings_testing": "Testing …",
  "settings_test_ok": "Connected to {version}",
  "settings_test_failed": "No connection: {error}",
  "settings_mode": "Connection type",
  "settings_mode_websocket": "WebSocket (live)",
  "settings_mode_http": "HTTP (polling every 2 s)",
  "settings_mode_http_hint": "For live updates enable Settings → Services → Control → \"Allow remote control from applications on other systems\" in Kodi.",
  "settings_mode_none": "Not connected",
  "settings_library": "Library",
  "settings_scan": "Update library",
  "settings_clean": "Clean library",
  "settings_clean_confirm": "Entries for files that no longer exist will be removed from the library. Continue?",
  "settings_scanning": "Updating …",
  "settings_cleaning": "Cleaning …",
  "settings_language": "Language",
  "settings_language_auto": "Automatic",
  "settings_about": "About",
  "settings_app_version": "App version",
  "settings_kodi_version": "Kodi version"
}
```

- [ ] **Step 2: Add the Paraglide Vite plugin**

In `vite.config.ts`, add the import and the plugin, keeping it **before** `svelte()`:
```ts
import { paraglideVitePlugin } from '@inlang/paraglide-js';
```
```ts
    plugins: [
      paraglideVitePlugin({
        project: './project.inlang',
        outdir: './src/paraglide',
        strategy: ['localStorage', 'preferredLanguage', 'baseLocale'],
        localStorageKey: 'mc.locale',
      }),
      svelte(),
      svelteTesting(),
    ],
```

Replace `tests/setup.ts` with:
```ts
import '@testing-library/jest-dom/vitest';

// Tests assert German UI strings; jsdom's navigator.language is en-US.
localStorage.setItem('mc.locale', 'de');
```

- [ ] **Step 3: Write the failing test**

`tests/unit/i18n/i18n.test.ts`:
```ts
import { beforeEach, describe, expect, it } from 'vitest';
import {
  currentLanguageChoice,
  getLocale,
  LOCALE_STORAGE_KEY,
  m,
  trackCount,
} from '../../../src/lib/i18n';

describe('i18n', () => {
  beforeEach(() => localStorage.setItem(LOCALE_STORAGE_KEY, 'de'));

  it('renders German messages by default in tests', () => {
    expect(getLocale()).toBe('de');
    expect(m.album_play()).toBe('Abspielen');
    expect(m.album_disc({ number: 2 })).toBe('CD 2');
  });

  it('pluralizes track counts', () => {
    expect(trackCount(1)).toBe('1 Titel');
    expect(trackCount(12)).toBe('12 Titel');
  });

  it('reports the stored language choice', () => {
    expect(currentLanguageChoice(localStorage)).toBe('de');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    expect(currentLanguageChoice(localStorage)).toBe('en');
    localStorage.removeItem(LOCALE_STORAGE_KEY);
    expect(currentLanguageChoice(localStorage)).toBe('auto');
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npx vitest run tests/unit/i18n`
Expected: FAIL, because `src/lib/i18n` cannot be resolved. (Paraglide output is generated into `src/paraglide/` when the plugin runs.)

- [ ] **Step 5: Implement**

`src/lib/i18n/index.ts`:
```ts
import { m } from '../../paraglide/messages.js';
import { getLocale, setLocale } from '../../paraglide/runtime.js';

export { m, getLocale };

export type LanguageChoice = 'auto' | 'de' | 'en';

/** Must match `localStorageKey` of the Paraglide plugin in vite.config.ts. */
export const LOCALE_STORAGE_KEY = 'mc.locale';

export function currentLanguageChoice(storage: Storage): LanguageChoice {
  const stored = storage.getItem(LOCALE_STORAGE_KEY);
  return stored === 'de' || stored === 'en' ? stored : 'auto';
}

/** Persist the choice and reload so every message re-renders in the new language. */
export function chooseLanguage(choice: LanguageChoice): void {
  if (choice === 'auto') {
    localStorage.removeItem(LOCALE_STORAGE_KEY);
    location.reload();
  } else {
    setLocale(choice);
  }
}

export function trackCount(count: number): string {
  return count === 1 ? m.album_track_count_one() : m.album_track_count_other({ count });
}
```

- [ ] **Step 6: Run the tests and type check**

Run: `npx vitest run tests/unit/i18n && npm run check`
Expected: PASS, 0 errors. If `localStorageKey` is rejected by the plugin's types, check the installed version's option name (`grep -rn "localStorageKey" node_modules/@inlang/paraglide-js/dist/compiler/compiler-options.d.ts`) and use it in both places. If the CDN module fetch fails in an offline environment, run `npm install -D @inlang/plugin-message-format` and point `modules` at `./node_modules/@inlang/plugin-message-format/dist/index.js`.

- [ ] **Step 7: Commit**

```bash
git add project.inlang messages src/lib/i18n vite.config.ts tests/setup.ts tests/unit/i18n package.json package-lock.json
git commit -m "feat(i18n): Paraglide with German default and English" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Hash router

**Files:**
- Create: `src/lib/router/router.svelte.ts`
- Test: `tests/unit/router/router.test.ts`

**Interfaces:**
- Consumes: `AlbumId`, `parseAlbumId` (Task 9).
- Produces:
  ```ts
  type Route = { name: 'albums' } | { name: 'album'; id: AlbumId } | { name: 'settings' };
  function parseHash(hash: string): Route;   // unknown → albums
  function hrefFor(route: Route): string;    // '#/albums' | '#/album/k%3A12' | '#/settings'
  class Router { route: Route /* $state */; constructor(win?: Window); navigate(route: Route): void; destroy(): void }
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/router/router.test.ts`:
```ts
import { afterEach, describe, expect, it } from 'vitest';
import { kodiAlbumId } from '../../../src/lib/library/ids';
import { hrefFor, parseHash, Router } from '../../../src/lib/router/router.svelte';

describe('parseHash', () => {
  it.each([
    ['', { name: 'albums' }],
    ['#/', { name: 'albums' }],
    ['#/albums', { name: 'albums' }],
    ['#/settings', { name: 'settings' }],
    ['#/album/k%3A12', { name: 'album', id: 'k:12' }],
    ['#/album/k:12', { name: 'album', id: 'k:12' }],
    ['#/album/garbage', { name: 'albums' }],
    ['#/nope', { name: 'albums' }],
  ])('%s', (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });
});

describe('hrefFor', () => {
  it('round-trips through parseHash', () => {
    const route = { name: 'album', id: kodiAlbumId(12) } as const;
    expect(hrefFor(route)).toBe('#/album/k%3A12');
    expect(parseHash(hrefFor(route))).toEqual(route);
    expect(hrefFor({ name: 'albums' })).toBe('#/albums');
    expect(hrefFor({ name: 'settings' })).toBe('#/settings');
  });
});

describe('Router', () => {
  let router: Router | undefined;
  afterEach(() => {
    router?.destroy();
    window.location.hash = '';
  });

  it('tracks hashchange events', () => {
    router = new Router(window);
    window.location.hash = '#/settings';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(router.route).toEqual({ name: 'settings' });
  });

  it('navigate() updates the hash and the route', () => {
    router = new Router(window);
    router.navigate({ name: 'album', id: kodiAlbumId(3) });
    expect(window.location.hash).toBe('#/album/k%3A3');
    expect(router.route).toEqual({ name: 'album', id: 'k:3' });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/router`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/router/router.svelte.ts`:
```ts
import { parseAlbumId, type AlbumId } from '../library/ids';

export type Route = { name: 'albums' } | { name: 'album'; id: AlbumId } | { name: 'settings' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#/, '').split('/').filter(Boolean);
  if (parts[0] === 'settings' && parts.length === 1) return { name: 'settings' };
  if (parts[0] === 'album' && parts.length === 2) {
    let raw: string;
    try {
      raw = decodeURIComponent(parts[1]!);
    } catch {
      return { name: 'albums' };
    }
    const id = parseAlbumId(raw);
    if (id) return { name: 'album', id };
  }
  return { name: 'albums' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'albums':
      return '#/albums';
    case 'album':
      return `#/album/${encodeURIComponent(route.id)}`;
    case 'settings':
      return '#/settings';
  }
}

export class Router {
  route = $state<Route>({ name: 'albums' });

  readonly #window: Window;
  readonly #onHashChange = () => {
    this.route = parseHash(this.#window.location.hash);
  };

  constructor(win: Window = window) {
    this.#window = win;
    this.route = parseHash(win.location.hash);
    win.addEventListener('hashchange', this.#onHashChange);
  }

  navigate(route: Route): void {
    this.#window.location.hash = hrefFor(route);
    this.route = route;
  }

  destroy(): void {
    this.#window.removeEventListener('hashchange', this.#onHashChange);
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/router`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/router tests/unit/router
git commit -m "feat(router): minimal hash router with opaque album ids" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 15: Design tokens and base UI primitives

Before starting, invoke `modern-web-guidance:modern-web-guidance` for range-input styling, bottom sheets, safe-area insets and `inert`. Adjust the CSS below if the guidance recommends a newer pattern, but keep the props and the accessible names unchanged.

**Files:**
- Create: `src/ui/tokens.css`, `src/ui/format.ts`, `src/ui/toasts.svelte.ts`, `src/ui/IconButton.svelte`, `src/ui/Slider.svelte`, `src/ui/Sheet.svelte`, `src/ui/ToastHost.svelte`, `src/ui/ConnectionBanner.svelte`, `src/ui/OfflineCard.svelte`, `src/ui/TabBar.svelte`
- Test: `tests/unit/ui/format.test.ts`, `tests/unit/ui/toasts.test.ts`, `tests/component/Slider.test.ts`, `tests/component/ConnectionBanner.test.ts`, `tests/component/TabBar.test.ts`, `tests/component/Sheet.test.ts`

**Interfaces:**
- Consumes: `m` (Task 13).
- Produces (the props are the contract):
  - `formatDuration(seconds: number): string`: `m:ss`, or `h:mm:ss` from 1 h on.
  - `toasts.show(message, kind?)`, `toasts.dismiss(id)`, `toasts.items`, and `withErrorToast(action, message): Promise<T | undefined>`.
  - `IconButton { label: string; onclick?; disabled?; size?: 'm' | 'l' | 'xl'; variant?: 'plain' | 'filled'; pressed?: boolean; children: Snippet }`
  - `Slider { value: number; max: number; label: string; disabled?; oncommit(v: number); onpreview?(v: number | null) }`
  - `Sheet { open: boolean; label: string; onclose(); children: Snippet }` renders `role="dialog"` named by `label`.
  - `ConnectionBanner { status: 'connecting' | 'connected' | 'reconnecting' | 'offline' }`
  - `OfflineCard { onretry(); settingsHref: string }`
  - `TabBar { tabs: { href; label; icon: Component; active: boolean }[] }`
  - Global CSS classes from `tokens.css`: `.button`, `.button.primary`, `.visually-hidden`.

- [ ] **Step 1: Write the failing unit and component tests**

`tests/unit/ui/format.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { formatDuration } from '../../../src/ui/format';

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [5.9, '0:05'],
    [65, '1:05'],
    [600, '10:00'],
    [3600, '1:00:00'],
    [3725, '1:02:05'],
    [-3, '0:00'],
    [Number.NaN, '0:00'],
  ])('%s → %s', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });
});
```

`tests/unit/ui/toasts.test.ts`:
```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toasts, withErrorToast } from '../../../src/ui/toasts.svelte';

describe('toasts', () => {
  afterEach(() => {
    for (const toast of toasts.items) toasts.dismiss(toast.id);
    vi.useRealTimers();
  });

  it('auto-dismisses after 4 s', () => {
    vi.useFakeTimers();
    toasts.show('Hallo');
    expect(toasts.items.map((t) => t.message)).toEqual(['Hallo']);
    vi.advanceTimersByTime(4000);
    expect(toasts.items).toEqual([]);
  });

  it('withErrorToast returns the result on success', async () => {
    await expect(withErrorToast(async () => 42, 'kaputt')).resolves.toBe(42);
    expect(toasts.items).toEqual([]);
  });

  it('withErrorToast shows the message and swallows the error on failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      withErrorToast(async () => {
        throw new Error('boom');
      }, 'Wiedergabe fehlgeschlagen'),
    ).resolves.toBeUndefined();
    expect(toasts.items.map((t) => t.message)).toEqual(['Wiedergabe fehlgeschlagen']);
    error.mockRestore();
  });
});
```

`tests/component/Slider.test.ts`:
```ts
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import Slider from '../../src/ui/Slider.svelte';

describe('Slider', () => {
  it('previews while dragging and commits once on release', async () => {
    const oncommit = vi.fn();
    const onpreview = vi.fn();
    render(Slider, { value: 10, max: 100, label: 'Position', oncommit, onpreview });
    const input = screen.getByRole('slider', { name: 'Position' }) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: '40' } });
    expect(onpreview).toHaveBeenLastCalledWith(40);
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent.change(input, { target: { value: '42' } });
    expect(oncommit).toHaveBeenCalledExactlyOnceWith(42);
    expect(onpreview).toHaveBeenLastCalledWith(null);
  });

  it('can be disabled', () => {
    render(Slider, { value: 0, max: 10, label: 'Position', disabled: true, oncommit: vi.fn() });
    expect(screen.getByRole('slider')).toBeDisabled();
  });
});
```

`tests/component/ConnectionBanner.test.ts`:
```ts
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ConnectionBanner from '../../src/ui/ConnectionBanner.svelte';

describe('ConnectionBanner', () => {
  it.each(['connecting', 'reconnecting'] as const)('is shown while %s', (status) => {
    render(ConnectionBanner, { status });
    expect(screen.getByRole('status')).toHaveTextContent('Verbindung zu Kodi wird hergestellt');
  });

  it.each(['connected', 'offline'] as const)('is hidden when %s', (status) => {
    render(ConnectionBanner, { status });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
```

`tests/component/TabBar.test.ts`:
```ts
import { Disc3, Settings } from '@lucide/svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import TabBar from '../../src/ui/TabBar.svelte';

describe('TabBar', () => {
  it('renders tab links and marks the active one', () => {
    render(TabBar, {
      tabs: [
        { href: '#/albums', label: 'Alben', icon: Disc3, active: true },
        { href: '#/settings', label: 'Einstellungen', icon: Settings, active: false },
      ],
    });
    const albums = screen.getByRole('link', { name: 'Alben' });
    expect(albums).toHaveAttribute('href', '#/albums');
    expect(albums).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Einstellungen' })).not.toHaveAttribute('aria-current');
  });
});
```

`tests/component/Sheet.test.ts`:
```ts
import { fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Sheet from '../../src/ui/Sheet.svelte';

const children = createRawSnippet(() => ({ render: () => '<p>Inhalt</p>' }));

describe('Sheet', () => {
  it('exposes an accessible dialog when open', () => {
    render(Sheet, { open: true, label: 'Läuft gerade', onclose: vi.fn(), children });
    expect(screen.getByRole('dialog', { name: 'Läuft gerade' })).toHaveTextContent('Inhalt');
  });

  it('is hidden from the accessibility tree when closed', () => {
    render(Sheet, { open: false, label: 'Läuft gerade', onclose: vi.fn(), children });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape', async () => {
    const onclose = vi.fn();
    render(Sheet, { open: true, label: 'Läuft gerade', onclose, children });
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/ui tests/component`
Expected: FAIL, because the modules cannot be resolved.

- [ ] **Step 3: Implement tokens, format and toasts**

`src/ui/tokens.css`:
```css
:root {
  color-scheme: dark;
  --color-bg: #0f0f12;
  --color-surface: #1a1a20;
  --color-surface-2: #24242c;
  --color-text: #f2f2f5;
  --color-text-muted: #a0a0ab;
  --color-accent: #ff6b5a;
  --color-accent-contrast: #1a0d0b;
  --color-danger: #ff5c5c;
  --color-border: rgb(255 255 255 / 0.08);

  --radius-s: 6px;
  --radius-m: 12px;
  --radius-l: 20px;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --touch: 48px;

  --font: -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, 'Segoe UI', Roboto, sans-serif;
  --text-s: 0.8125rem;
  --text-m: 1rem;
  --text-l: 1.25rem;
  --text-xl: 1.75rem;

  --tabbar-height: 56px;
  --miniplayer-height: 64px;
  --safe-top: env(safe-area-inset-top, 0px);
  --safe-right: env(safe-area-inset-right, 0px);
  --safe-bottom: env(safe-area-inset-bottom, 0px);
  --safe-left: env(safe-area-inset-left, 0px);
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  background: var(--color-bg);
  color: var(--color-text);
  font-family: var(--font);
  font-size: var(--text-m);
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  -webkit-text-size-adjust: 100%;
  overscroll-behavior-y: none;
}

button,
input,
select {
  font: inherit;
  color: inherit;
}

a {
  color: inherit;
}

:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}

.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: var(--touch);
  padding: 0 var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface-2);
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.button.primary {
  border-color: transparent;
  background: var(--color-accent);
  color: var(--color-accent-contrast);
}

.button:disabled {
  opacity: 0.5;
  cursor: default;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

`src/ui/format.ts`:
```ts
export function formatDuration(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
```

`src/ui/toasts.svelte.ts`:
```ts
export type Toast = { id: number; message: string; kind: 'error' | 'info' };

const DURATION_MS = 4000;

class ToastQueue {
  items = $state<Toast[]>([]);
  #nextId = 1;

  show(message: string, kind: Toast['kind'] = 'error'): void {
    const toast = { id: this.#nextId++, message, kind };
    this.items = [...this.items, toast];
    setTimeout(() => this.dismiss(toast.id), DURATION_MS);
  }

  dismiss(id: number): void {
    this.items = this.items.filter((toast) => toast.id !== id);
  }
}

export const toasts = new ToastQueue();

/** Run a user-triggered action; on failure log it and show `message`. Never rejects. */
export async function withErrorToast<T>(
  action: () => Promise<T>,
  message: string,
): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    console.error(message, error);
    toasts.show(message);
    return undefined;
  }
}
```

- [ ] **Step 4: Implement the components**

`src/ui/IconButton.svelte`:
```svelte
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    onclick,
    disabled = false,
    size = 'm',
    variant = 'plain',
    pressed,
    children,
  }: {
    label: string;
    onclick?: (event: MouseEvent) => void;
    disabled?: boolean;
    size?: 'm' | 'l' | 'xl';
    variant?: 'plain' | 'filled';
    pressed?: boolean;
    children: Snippet;
  } = $props();
</script>

<button
  type="button"
  class="icon-button {size} {variant}"
  aria-label={label}
  title={label}
  aria-pressed={pressed}
  {disabled}
  {onclick}
>
  {@render children()}
</button>

<style>
  .icon-button {
    display: inline-grid;
    place-items: center;
    width: var(--touch);
    height: var(--touch);
    padding: 0;
    border: none;
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
    transition: transform 120ms var(--ease), background 120ms var(--ease);
  }
  .icon-button:active:not(:disabled) {
    transform: scale(0.92);
  }
  .icon-button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .l {
    width: 56px;
    height: 56px;
  }
  .xl {
    width: 72px;
    height: 72px;
  }
  .filled {
    background: var(--color-text);
    color: var(--color-bg);
  }
  .icon-button[aria-pressed='true'] {
    color: var(--color-accent);
  }
  .icon-button :global(svg) {
    width: 24px;
    height: 24px;
  }
  .l :global(svg) {
    width: 28px;
    height: 28px;
  }
  .xl :global(svg) {
    width: 36px;
    height: 36px;
  }
</style>
```

`src/ui/Slider.svelte`:
```svelte
<script lang="ts">
  let {
    value,
    max,
    label,
    disabled = false,
    oncommit,
    onpreview,
  }: {
    value: number;
    max: number;
    label: string;
    disabled?: boolean;
    oncommit: (value: number) => void;
    onpreview?: (value: number | null) => void;
  } = $props();

  let dragging = $state<number | null>(null);
  const shown = $derived(dragging ?? value);
  const fill = $derived(max > 0 ? (Math.min(shown, max) / max) * 100 : 0);
</script>

<input
  type="range"
  min="0"
  max={max > 0 ? max : 1}
  step="1"
  value={shown}
  aria-label={label}
  {disabled}
  style:--fill="{fill}%"
  oninput={(event) => {
    dragging = Number(event.currentTarget.value);
    onpreview?.(dragging);
  }}
  onchange={(event) => {
    const committed = Number(event.currentTarget.value);
    dragging = null;
    onpreview?.(null);
    oncommit(committed);
  }}
/>

<style>
  input {
    width: 100%;
    height: var(--touch);
    margin: 0;
    background: transparent;
    appearance: none;
    touch-action: none;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(
      to right,
      var(--color-text) var(--fill),
      rgb(255 255 255 / 0.2) var(--fill)
    );
  }
  input::-webkit-slider-thumb {
    width: 16px;
    height: 16px;
    margin-top: -6px;
    border-radius: 50%;
    background: var(--color-text);
    appearance: none;
  }
  input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: rgb(255 255 255 / 0.2);
  }
  input::-moz-range-progress {
    height: 4px;
    border-radius: 2px;
    background: var(--color-text);
  }
  input::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border: none;
    border-radius: 50%;
    background: var(--color-text);
  }
  input:disabled {
    opacity: 0.4;
  }
</style>
```

`src/ui/Sheet.svelte`:
```svelte
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    open,
    label,
    onclose,
    children,
  }: { open: boolean; label: string; onclose: () => void; children: Snippet } = $props();

  const CLOSE_THRESHOLD_PX = 120;
  let startY = $state<number | null>(null);
  let dragY = $state(0);

  function onpointerdown(event: PointerEvent) {
    startY = event.clientY;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function onpointermove(event: PointerEvent) {
    if (startY !== null) dragY = Math.max(0, event.clientY - startY);
  }

  function onpointerup() {
    if (startY === null) return;
    const shouldClose = dragY > CLOSE_THRESHOLD_PX;
    startY = null;
    dragY = 0;
    if (shouldClose) onclose();
  }

  function onkeydown(event: KeyboardEvent) {
    if (open && event.key === 'Escape') onclose();
  }
</script>

<svelte:window {onkeydown} />

<div
  class="sheet"
  class:dragging={startY !== null}
  role="dialog"
  aria-modal="true"
  aria-label={label}
  aria-hidden={!open}
  inert={!open}
  style:transform={open ? `translateY(${dragY}px)` : 'translateY(100%)'}
>
  <div
    class="grabber"
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
  >
    <span></span>
  </div>
  {@render children()}
</div>

<style>
  .sheet {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
    overflow-y: auto;
    background: linear-gradient(180deg, var(--color-surface-2), var(--color-bg) 70%);
    transition: transform 280ms var(--ease);
  }
  .sheet.dragging {
    transition: none;
  }
  .grabber {
    display: grid;
    place-items: center;
    height: 32px;
    flex: none;
    touch-action: none;
  }
  .grabber span {
    width: 40px;
    height: 5px;
    border-radius: 3px;
    background: rgb(255 255 255 / 0.3);
  }
</style>
```

`src/ui/ToastHost.svelte`:
```svelte
<script lang="ts">
  import { toasts } from './toasts.svelte';
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each toasts.items as toast (toast.id)}
    <button type="button" class="toast {toast.kind}" onclick={() => toasts.dismiss(toast.id)}>
      {toast.message}
    </button>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    inset-inline: var(--space-4);
    top: calc(var(--safe-top) + var(--space-3));
    z-index: 100;
    display: grid;
    gap: var(--space-2);
    justify-items: center;
    pointer-events: none;
  }
  .toast {
    min-height: var(--touch);
    padding: var(--space-3) var(--space-5);
    border: none;
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.4);
    pointer-events: auto;
  }
  .toast.error {
    background: var(--color-danger);
    color: #fff;
  }
</style>
```

`src/ui/ConnectionBanner.svelte`:
```svelte
<script lang="ts">
  import { m } from '../lib/i18n';

  let { status }: { status: 'connecting' | 'connected' | 'reconnecting' | 'offline' } = $props();
  const visible = $derived(status === 'connecting' || status === 'reconnecting');
</script>

{#if visible}
  <div class="banner" role="status">{m.connection_reconnecting()}</div>
{/if}

<style>
  .banner {
    position: fixed;
    inset-inline: 0;
    top: 0;
    z-index: 40;
    padding: calc(var(--safe-top) + var(--space-1)) var(--space-4) var(--space-1);
    background: var(--color-surface-2);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    text-align: center;
  }
</style>
```

`src/ui/OfflineCard.svelte`:
```svelte
<script lang="ts">
  import { m } from '../lib/i18n';

  let { onretry, settingsHref }: { onretry: () => void; settingsHref: string } = $props();
</script>

<div class="offline" role="alert">
  <h2>{m.offline_title()}</h2>
  <p>{m.offline_body()}</p>
  <div class="actions">
    <button type="button" class="button primary" onclick={onretry}>{m.retry()}</button>
    <a class="button" href={settingsHref}>{m.offline_open_settings()}</a>
  </div>
</div>

<style>
  .offline {
    display: grid;
    gap: var(--space-3);
    max-width: 32rem;
    margin: 20vh auto 0;
    padding: var(--space-5);
    border-radius: var(--radius-l);
    background: var(--color-surface);
    text-align: center;
  }
  h2 {
    margin: 0;
  }
  p {
    margin: 0;
    color: var(--color-text-muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    justify-content: center;
  }
</style>
```

`src/ui/TabBar.svelte`:
```svelte
<script lang="ts">
  import type { Component } from 'svelte';

  type Tab = {
    href: string;
    label: string;
    icon: Component<{ size?: number | string }>;
    active: boolean;
  };

  let { tabs }: { tabs: Tab[] } = $props();
</script>

<nav class="tabbar">
  {#each tabs as tab (tab.href)}
    <a href={tab.href} class:active={tab.active} aria-current={tab.active ? 'page' : undefined}>
      <tab.icon size={24} aria-hidden="true" />
      <span>{tab.label}</span>
    </a>
  {/each}
</nav>

<style>
  .tabbar {
    display: flex;
    height: calc(var(--tabbar-height) + var(--safe-bottom));
    padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
    border-top: 1px solid var(--color-border);
    background: rgb(15 15 18 / 0.85);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
  }
  a {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    color: var(--color-text-muted);
    font-size: 0.6875rem;
    text-decoration: none;
  }
  a.active {
    color: var(--color-accent);
  }
</style>
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/ui tests/component && npm run check`
Expected: PASS, 0 errors. If TypeScript rejects passing lucide icons to `TabBar` (a prop type mismatch), widen the `icon` prop type to `Component<any>` and add an `// eslint-disable-next-line @typescript-eslint/no-explicit-any` comment above it.

- [ ] **Step 6: Commit**

```bash
git add src/ui tests/unit/ui tests/component
git commit -m "feat(ui): design tokens and base primitives (buttons, slider, sheet, toasts, banner, tab bar)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 16: Music UI primitives (cover, album tile, track row, A–Z scrubber, mini-player)

Before starting, invoke `modern-web-guidance:modern-web-guidance` for `content-visibility`, lazy images and pointer-capture gestures.

**Files:**
- Create: `src/ui/Cover.svelte`, `src/ui/AlbumTile.svelte`, `src/ui/TrackRow.svelte`, `src/ui/AlphabetScrubber.svelte`, `src/ui/MiniPlayer.svelte`
- Modify: `tests/setup.ts` (add a PointerEvent polyfill for jsdom)
- Test: `tests/component/Cover.test.ts`, `tests/component/AlbumTile.test.ts`, `tests/component/TrackRow.test.ts`, `tests/component/AlphabetScrubber.test.ts`, `tests/component/MiniPlayer.test.ts`

**Interfaces:**
- Consumes: `IconButton`, `formatDuration`, `m` (Tasks 13, 15).
- Produces (props):
  - `Cover { src?: string; placeholder: { initials: string; hue: number }; alt?: string; size?: 'thumb' | 'tile' | 'hero' }`
  - `AlbumTile { href: string; title: string; artist: string; coverSrc?: string; placeholder }`
  - `TrackRow { number: number; title: string; artist?: string; duration: number; playing?: boolean; disabled?: boolean; onplay() }`: a button whose accessible name contains the title.
  - `AlphabetScrubber { letters: string[]; onselect(letter: string) }`
  - `MiniPlayer { title; artist; coverSrc?; placeholder; playing: boolean; disabled?; ontoggle(); onopen() }` renders `<section aria-label={m.now_playing()}>`.

- [ ] **Step 1: Add the PointerEvent polyfill**

Append to `tests/setup.ts`:
```ts
// jsdom lacks PointerEvent; testing-library falls back to a plain Event without clientY otherwise.
if (!('PointerEvent' in window)) {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  }
  Object.defineProperty(window, 'PointerEvent', { value: PointerEventPolyfill });
}
```

- [ ] **Step 2: Write the failing tests**

`tests/component/Cover.test.ts`:
```ts
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import Cover from '../../src/ui/Cover.svelte';

const placeholder = { initials: 'AR', hue: 200 };

describe('Cover', () => {
  it('shows the image when a src is given', () => {
    render(Cover, { src: '/image/x', placeholder, alt: 'Arrival' });
    const img = screen.getByRole('img', { name: 'Arrival' });
    expect(img).toHaveAttribute('src', '/image/x');
    expect(img).toHaveAttribute('loading', 'lazy');
  });

  it('shows initials without a src', () => {
    const { container } = render(Cover, { placeholder });
    expect(container).toHaveTextContent('AR');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('falls back to initials when the image fails to load', async () => {
    const { container } = render(Cover, { src: '/image/broken', placeholder, alt: 'x' });
    await fireEvent.error(screen.getByRole('img'));
    expect(container).toHaveTextContent('AR');
  });
});
```

`tests/component/AlbumTile.test.ts`:
```ts
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import AlbumTile from '../../src/ui/AlbumTile.svelte';

describe('AlbumTile', () => {
  it('is a link named by title and artist', () => {
    render(AlbumTile, {
      href: '#/album/k%3A8',
      title: 'Zwei Seiten',
      artist: 'Testband',
      placeholder: { initials: 'ZS', hue: 10 },
    });
    const link = screen.getByRole('link', { name: /Zwei Seiten/ });
    expect(link).toHaveAttribute('href', '#/album/k%3A8');
    expect(link).toHaveTextContent('Testband');
  });
});
```

`tests/component/TrackRow.test.ts`:
```ts
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import TrackRow from '../../src/ui/TrackRow.svelte';

describe('TrackRow', () => {
  it('shows number, title, duration and plays on tap', async () => {
    const onplay = vi.fn();
    render(TrackRow, { number: 3, title: 'Dritter Titel', duration: 60, onplay });
    const row = screen.getByRole('button', { name: /Dritter Titel/ });
    expect(row).toHaveTextContent('3');
    expect(row).toHaveTextContent('1:00');
    await fireEvent.click(row);
    expect(onplay).toHaveBeenCalledOnce();
  });

  it('shows the track artist only when given', () => {
    render(TrackRow, { number: 1, title: 'Fernando', artist: 'ABBA', duration: 250, onplay: vi.fn() });
    expect(screen.getByRole('button')).toHaveTextContent('ABBA');
  });

  it('marks the playing track', () => {
    render(TrackRow, { number: 1, title: 'X', duration: 1, playing: true, onplay: vi.fn() });
    expect(screen.getByRole('button')).toHaveAttribute('aria-current', 'true');
  });
});
```

`tests/component/AlphabetScrubber.test.ts`:
```ts
import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import AlphabetScrubber from '../../src/ui/AlphabetScrubber.svelte';

const letters = ['#', 'A', 'B', 'D', 'Z'];

function setup() {
  const onselect = vi.fn();
  const { container } = render(AlphabetScrubber, { letters, onselect });
  const strip = container.querySelector('.scrubber') as HTMLElement;
  // 5 letters over 100 px → 20 px each
  strip.getBoundingClientRect = () =>
    ({ top: 0, height: 100, left: 0, width: 24, bottom: 100, right: 24, x: 0, y: 0 }) as DOMRect;
  return { onselect, strip, container };
}

describe('AlphabetScrubber', () => {
  it('selects the letter under the finger and follows the drag', async () => {
    const { onselect, strip, container } = setup();
    await fireEvent.pointerDown(strip, { clientY: 25 });
    await fireEvent.pointerMove(strip, { clientY: 30 });
    await fireEvent.pointerMove(strip, { clientY: 95 });
    expect(onselect.mock.calls.map((c) => c[0])).toEqual(['A', 'Z']);
    expect(container.querySelector('.bubble')).toHaveTextContent('Z');
    await fireEvent.pointerUp(strip);
    expect(container.querySelector('.bubble')).toBeNull();
  });

  it('clamps outside the strip', async () => {
    const { onselect, strip } = setup();
    await fireEvent.pointerDown(strip, { clientY: -50 });
    await fireEvent.pointerMove(strip, { clientY: 500 });
    expect(onselect.mock.calls.map((c) => c[0])).toEqual(['#', 'Z']);
  });

  it('ignores moves without a press', async () => {
    const { onselect, strip } = setup();
    await fireEvent.pointerMove(strip, { clientY: 50 });
    expect(onselect).not.toHaveBeenCalled();
  });
});
```

`tests/component/MiniPlayer.test.ts`:
```ts
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import MiniPlayer from '../../src/ui/MiniPlayer.svelte';

function setup(playing = true) {
  const ontoggle = vi.fn();
  const onopen = vi.fn();
  render(MiniPlayer, {
    title: 'Dancing Queen',
    artist: 'ABBA',
    placeholder: { initials: 'AR', hue: 1 },
    playing,
    ontoggle,
    onopen,
  });
  return { ontoggle, onopen };
}

describe('MiniPlayer', () => {
  it('is a labelled region showing title and artist', () => {
    setup();
    const region = screen.getByRole('region', { name: 'Läuft gerade' });
    expect(region).toHaveTextContent('Dancing Queen');
    expect(region).toHaveTextContent('ABBA');
  });

  it('toggles playback without opening', async () => {
    const { ontoggle, onopen } = setup(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(ontoggle).toHaveBeenCalledOnce();
    expect(onopen).not.toHaveBeenCalled();
  });

  it('shows Play when paused', () => {
    setup(false);
    expect(screen.getByRole('button', { name: 'Abspielen' })).toBeInTheDocument();
  });

  it('opens Now Playing when the track info is tapped', async () => {
    const { onopen } = setup();
    await fireEvent.click(screen.getByRole('button', { name: /Dancing Queen/ }));
    expect(onopen).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/component`
Expected: FAIL. The new components cannot be resolved.

- [ ] **Step 4: Implement the components**

`src/ui/Cover.svelte`:
```svelte
<script lang="ts">
  let {
    src,
    placeholder,
    alt = '',
    size = 'tile',
  }: {
    src?: string;
    placeholder: { initials: string; hue: number };
    alt?: string;
    size?: 'thumb' | 'tile' | 'hero';
  } = $props();

  let failed = $state(false);
  $effect.pre(() => {
    void src;
    failed = false;
  });
</script>

<div class="cover {size}" style:--hue={placeholder.hue}>
  {#if src && !failed}
    <img {src} {alt} loading="lazy" decoding="async" onerror={() => (failed = true)} />
  {:else}
    <span class="initials" aria-hidden="true">{placeholder.initials}</span>
  {/if}
</div>

<style>
  .cover {
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: var(--radius-m);
    background: hsl(var(--hue) 45% 32%);
  }
  .tile {
    width: 100%;
  }
  .thumb {
    width: 48px;
    flex: none;
    border-radius: var(--radius-s);
  }
  .hero {
    width: min(78vw, 46vh, 420px);
    border-radius: var(--radius-l);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.5);
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .initials {
    color: rgb(255 255 255 / 0.85);
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .thumb .initials {
    font-size: 1rem;
  }
  .hero .initials {
    font-size: 4rem;
  }
</style>
```

`src/ui/AlbumTile.svelte`:
```svelte
<script lang="ts">
  import Cover from './Cover.svelte';

  let {
    href,
    title,
    artist,
    coverSrc,
    placeholder,
  }: {
    href: string;
    title: string;
    artist: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
  } = $props();
</script>

<a class="tile" {href}>
  <Cover src={coverSrc} {placeholder} />
  <span class="title">{title}</span>
  <span class="artist">{artist}</span>
</a>

<style>
  .tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: inherit;
    text-decoration: none;
    content-visibility: auto;
    contain-intrinsic-size: auto 240px;
    transition: transform 120ms var(--ease);
  }
  .tile:active {
    transform: scale(0.97);
  }
  .title,
  .artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    margin-top: var(--space-1);
    font-weight: 600;
  }
  .artist {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
</style>
```

`src/ui/TrackRow.svelte`:
```svelte
<script lang="ts">
  import { formatDuration } from './format';

  let {
    number,
    title,
    artist,
    duration,
    playing = false,
    disabled = false,
    onplay,
  }: {
    number: number;
    title: string;
    artist?: string;
    duration: number;
    playing?: boolean;
    disabled?: boolean;
    onplay: () => void;
  } = $props();
</script>

<button
  type="button"
  class="row"
  class:playing
  aria-current={playing ? 'true' : undefined}
  {disabled}
  onclick={onplay}
>
  <span class="number">{number}</span>
  <span class="text">
    <span class="title">{title}</span>
    {#if artist}<span class="artist">{artist}</span>{/if}
  </span>
  <span class="duration">{formatDuration(duration)}</span>
</button>

<style>
  .row {
    display: grid;
    grid-template-columns: 2rem 1fr auto;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 56px;
    padding: var(--space-2) var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    text-align: start;
    cursor: pointer;
  }
  .row:active:not(:disabled) {
    background: var(--color-surface-2);
  }
  .row:disabled {
    opacity: 0.5;
  }
  .number,
  .duration {
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }
  .number {
    text-align: end;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title,
  .artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .artist {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .playing .title,
  .playing .number {
    color: var(--color-accent);
    font-weight: 600;
  }
</style>
```

`src/ui/AlphabetScrubber.svelte`:
```svelte
<script lang="ts">
  let { letters, onselect }: { letters: string[]; onselect: (letter: string) => void } = $props();

  let strip: HTMLElement | undefined = $state();
  let active = $state<string | null>(null);

  function letterAt(clientY: number): string | null {
    if (!strip || letters.length === 0) return null;
    const rect = strip.getBoundingClientRect();
    if (rect.height === 0) return null;
    const index = Math.floor(((clientY - rect.top) / rect.height) * letters.length);
    return letters[Math.min(letters.length - 1, Math.max(0, index))] ?? null;
  }

  function pick(clientY: number) {
    const letter = letterAt(clientY);
    if (letter && letter !== active) {
      active = letter;
      onselect(letter);
    }
  }

  function onpointerdown(event: PointerEvent) {
    event.preventDefault();
    strip?.setPointerCapture?.(event.pointerId);
    pick(event.clientY);
  }

  function onpointermove(event: PointerEvent) {
    if (active !== null) pick(event.clientY);
  }

  function release() {
    active = null;
  }
</script>

<!-- Touch accelerator only; the album grid itself stays fully accessible. -->
<div
  class="scrubber"
  bind:this={strip}
  aria-hidden="true"
  {onpointerdown}
  {onpointermove}
  onpointerup={release}
  onpointercancel={release}
>
  {#each letters as letter (letter)}
    <span class:active={letter === active}>{letter}</span>
  {/each}
</div>
{#if active}
  <div class="bubble" aria-hidden="true">{active}</div>
{/if}

<style>
  .scrubber {
    position: fixed;
    top: calc(var(--safe-top) + 96px);
    right: calc(var(--safe-right) + 2px);
    bottom: calc(var(--tabbar-height) + var(--miniplayer-height) + var(--safe-bottom) + 16px);
    z-index: 5;
    display: flex;
    flex-direction: column;
    justify-content: space-evenly;
    width: 24px;
    color: var(--color-accent);
    font-size: 0.6875rem;
    font-weight: 700;
    text-align: center;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  span.active {
    transform: scale(1.4);
  }
  .bubble {
    position: fixed;
    top: 40%;
    left: 50%;
    z-index: 6;
    display: grid;
    place-items: center;
    width: 96px;
    height: 96px;
    border-radius: var(--radius-l);
    background: rgb(36 36 44 / 0.9);
    font-size: 3rem;
    font-weight: 700;
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
</style>
```

`src/ui/MiniPlayer.svelte`:
```svelte
<script lang="ts">
  import { Pause, Play } from '@lucide/svelte';
  import { m } from '../lib/i18n';
  import Cover from './Cover.svelte';
  import IconButton from './IconButton.svelte';

  let {
    title,
    artist,
    coverSrc,
    placeholder,
    playing,
    disabled = false,
    ontoggle,
    onopen,
  }: {
    title: string;
    artist: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
    playing: boolean;
    disabled?: boolean;
    ontoggle: () => void;
    onopen: () => void;
  } = $props();

  const SWIPE_UP_PX = 40;
  let startY: number | null = null;
</script>

<section
  class="mini"
  aria-label={m.now_playing()}
  onpointerdown={(event) => (startY = event.clientY)}
  onpointerup={(event) => {
    if (startY !== null && startY - event.clientY > SWIPE_UP_PX) onopen();
    startY = null;
  }}
>
  <button type="button" class="open" onclick={onopen}>
    <Cover src={coverSrc} {placeholder} size="thumb" />
    <span class="text">
      <span class="title">{title}</span>
      <span class="artist">{artist}</span>
    </span>
  </button>
  <IconButton label={playing ? m.player_pause() : m.player_play()} {disabled} onclick={ontoggle}>
    {#if playing}<Pause />{:else}<Play />{/if}
  </IconButton>
</section>

<style>
  .mini {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--miniplayer-height);
    margin: 0 var(--space-2);
    padding: var(--space-2);
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    box-shadow: 0 -4px 24px rgb(0 0 0 / 0.35);
  }
  .open {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    height: 100%;
    padding: 0;
    border: none;
    background: transparent;
    text-align: start;
    cursor: pointer;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title,
  .artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    font-weight: 600;
  }
  .artist {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
</style>
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/component && npm run check`
Expected: PASS, 0 errors.

- [ ] **Step 6: Commit**

```bash
git add src/ui tests/component tests/setup.ts
git commit -m "feat(ui): cover, album tile, track row, A–Z scrubber and mini-player" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 17: Composition root and app shell

**Files:**
- Create: `src/app/services.ts`, `src/app/context.ts`, `src/routes/Albums.svelte`, `src/routes/Album.svelte`, `src/routes/NowPlaying.svelte`, `src/routes/Settings.svelte` (placeholders, filled in Tasks 18–21)
- Modify: `src/App.svelte` (replace entirely)
- Delete: `tests/unit/smoke.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 4–16.
- Produces:
  ```ts
  interface Services {
    connection: Connection; library: LibraryRepository; albums: AlbumList;
    playback: PlaybackService; player: PlayerStore; maintenance: LibraryMaintenanceStore;
    router: Router; endpoints: Endpoints; overrides: ConnectionOverrides;
    artwork: (ref: ArtworkRef | undefined) => string | undefined;
    saveOverrides: (overrides: ConnectionOverrides) => void;   // persists + reloads the page
    describeKodi: () => Promise<string>;
    stop: () => void;
  }
  function createServices(win?: Window): Services;
  function setServices(services: Services): void;   // context.ts
  function getServices(): Services;                 // context.ts (throws if missing)
  ```
  Placeholder route components accept their final props: `Album { id: AlbumId }`, `NowPlaying { open: boolean; onclose: () => void }`.

- [ ] **Step 1: Write the composition root and context**

`src/app/services.ts`:
```ts
import { artworkUrl, type ArtworkRef } from '../lib/artwork/artwork';
import { Connection } from '../lib/connection/connection.svelte';
import { resolveEndpoints, type ConnectionOverrides, type Endpoints } from '../lib/connection/endpoints';
import { describeKodi } from '../lib/connection/probe';
import { loadOverrides, saveOverrides } from '../lib/connection/settings';
import { KodiApi } from '../lib/kodi/api/api';
import { HttpTransport } from '../lib/kodi/rpc/http-transport';
import { WebSocketTransport } from '../lib/kodi/rpc/websocket-transport';
import { AlbumList } from '../lib/library/album-list.svelte';
import { KodiLiveRepository } from '../lib/library/kodi-live-repository';
import { LibraryMaintenanceStore } from '../lib/library/maintenance.svelte';
import type { LibraryRepository } from '../lib/library/repository';
import { PlaybackService } from '../lib/playback/playback-service';
import { DEFAULT_VOLUME_MODE } from '../lib/playback/volume-mode';
import { PlayerStore } from '../lib/player/player-store.svelte';
import { Router } from '../lib/router/router.svelte';

export interface Services {
  connection: Connection;
  library: LibraryRepository;
  albums: AlbumList;
  playback: PlaybackService;
  player: PlayerStore;
  maintenance: LibraryMaintenanceStore;
  router: Router;
  endpoints: Endpoints;
  overrides: ConnectionOverrides;
  artwork: (ref: ArtworkRef | undefined) => string | undefined;
  saveOverrides: (overrides: ConnectionOverrides) => void;
  describeKodi: () => Promise<string>;
  stop: () => void;
}

function logBackground(what: string) {
  return (error: unknown) => console.warn(`${what} failed`, error);
}

/** The only place that wires Kodi-specific modules to the rest of the app. */
export function createServices(win: Window = window): Services {
  const overrides = loadOverrides(win.localStorage);
  const endpoints = resolveEndpoints(win.location, overrides, import.meta.env.DEV);

  const connection = new Connection({
    endpoints,
    transports: {
      websocket: (url) => new WebSocketTransport(url),
      http: (url) => new HttpTransport(url),
    },
  });
  const api = new KodiApi(connection.client);
  const library = new KodiLiveRepository(api);
  const albums = new AlbumList(library);
  const player = new PlayerStore(api);
  const playback = new PlaybackService(api, {
    activePlayerId: () => player.playerId,
    volumeMode: DEFAULT_VOLUME_MODE,
  });
  const maintenance = new LibraryMaintenanceStore(api);
  const router = new Router(win);

  const stops = [
    player.start(),
    maintenance.start(),
    maintenance.onJobFinished(() => void albums.refresh()),
    connection.onConnected(() => {
      player.setPolling(connection.mode === 'http');
      void player.resync().catch(logBackground('Player resync'));
      void maintenance.resync().catch(logBackground('Maintenance resync'));
    }),
  ];

  const onVisibility = () => {
    if (win.document.visibilityState === 'visible') void connection.checkAlive();
  };
  win.document.addEventListener('visibilitychange', onVisibility);

  connection.start();

  return {
    connection,
    library,
    albums,
    playback,
    player,
    maintenance,
    router,
    endpoints,
    overrides,
    artwork: (ref) => (ref ? artworkUrl(ref, endpoints.httpBase) : undefined),
    saveOverrides: (next) => {
      saveOverrides(win.localStorage, next);
      win.location.reload();
    },
    describeKodi: () => describeKodi(connection.client),
    stop: () => {
      win.document.removeEventListener('visibilitychange', onVisibility);
      for (const stop of stops) stop();
      router.destroy();
      connection.stop();
    },
  };
}
```

`src/app/context.ts`:
```ts
import { getContext, setContext } from 'svelte';
import type { Services } from './services';

const KEY = Symbol('services');

export function setServices(services: Services): void {
  setContext(KEY, services);
}

export function getServices(): Services {
  const services = getContext<Services | undefined>(KEY);
  if (!services) throw new Error('Services not provided: render inside App.svelte');
  return services;
}
```

- [ ] **Step 2: Write the placeholder routes**

`src/routes/Albums.svelte`:
```svelte
<h1>Alben</h1>
```

`src/routes/Album.svelte`:
```svelte
<script lang="ts">
  import type { AlbumId } from '../lib/library/ids';

  let { id }: { id: AlbumId } = $props();
</script>

<h1>{id}</h1>
```

`src/routes/NowPlaying.svelte`:
```svelte
<script lang="ts">
  let { open, onclose }: { open: boolean; onclose: () => void } = $props();
</script>

{#if open}<button type="button" onclick={onclose}>×</button>{/if}
```

`src/routes/Settings.svelte`:
```svelte
<h1>Einstellungen</h1>
```

- [ ] **Step 3: Replace `src/App.svelte` with the shell**

`src/App.svelte`:
```svelte
<script lang="ts">
  import './ui/tokens.css';
  import { Disc3, Settings as SettingsIcon } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { setServices } from './app/context';
  import { createServices } from './app/services';
  import { placeholderFor } from './lib/artwork/artwork';
  import { m } from './lib/i18n';
  import { hrefFor } from './lib/router/router.svelte';
  import Album from './routes/Album.svelte';
  import Albums from './routes/Albums.svelte';
  import NowPlaying from './routes/NowPlaying.svelte';
  import Settings from './routes/Settings.svelte';
  import ConnectionBanner from './ui/ConnectionBanner.svelte';
  import MiniPlayer from './ui/MiniPlayer.svelte';
  import OfflineCard from './ui/OfflineCard.svelte';
  import TabBar from './ui/TabBar.svelte';
  import ToastHost from './ui/ToastHost.svelte';
  import { withErrorToast } from './ui/toasts.svelte';

  const services = createServices();
  setServices(services);
  onDestroy(services.stop);

  const { connection, player, playback, router, artwork } = services;
  let nowPlayingOpen = $state(false);
  const route = $derived(router.route);
  const showOffline = $derived(connection.status === 'offline' && route.name !== 'settings');

  const tabs = $derived([
    {
      href: hrefFor({ name: 'albums' }),
      label: m.nav_albums(),
      icon: Disc3,
      active: route.name === 'albums' || route.name === 'album',
    },
    {
      href: hrefFor({ name: 'settings' }),
      label: m.nav_settings(),
      icon: SettingsIcon,
      active: route.name === 'settings',
    },
  ]);
</script>

<ConnectionBanner status={connection.status} />

<main class:with-player={player.item !== null}>
  {#if showOffline}
    <OfflineCard onretry={() => connection.retryNow()} settingsHref={hrefFor({ name: 'settings' })} />
  {:else if route.name === 'album'}
    {#key route.id}
      <Album id={route.id} />
    {/key}
  {:else if route.name === 'settings'}
    <Settings />
  {:else}
    <Albums />
  {/if}
</main>

<div class="bottom">
  {#if player.item}
    <MiniPlayer
      title={player.item.title}
      artist={player.item.artist}
      coverSrc={artwork(player.item.artwork)}
      placeholder={placeholderFor(player.item.album || player.item.title)}
      playing={player.playing}
      disabled={connection.status !== 'connected'}
      ontoggle={() => void withErrorToast(() => playback.togglePause(), m.toast_action_failed())}
      onopen={() => (nowPlayingOpen = true)}
    />
  {/if}
  <TabBar {tabs} />
</div>

<NowPlaying open={nowPlayingOpen} onclose={() => (nowPlayingOpen = false)} />
<ToastHost />

<style>
  main {
    min-height: 100dvh;
    padding: calc(var(--safe-top) + var(--space-4)) calc(var(--safe-right) + var(--space-4))
      calc(var(--tabbar-height) + var(--safe-bottom) + var(--space-5))
      calc(var(--safe-left) + var(--space-4));
  }
  main.with-player {
    padding-bottom: calc(
      var(--tabbar-height) + var(--miniplayer-height) + var(--safe-bottom) + var(--space-6)
    );
  }
  .bottom {
    position: fixed;
    inset-inline: 0;
    bottom: 0;
    z-index: 10;
    display: grid;
    gap: var(--space-2);
  }
</style>
```

- [ ] **Step 4: Delete the scaffold smoke test and verify**

Run: `git rm tests/unit/smoke.test.ts && npx vitest run && npm run check && npm run lint`
Expected: all tests PASS, 0 type errors, lint clean. The ESLint rule must not flag `src/App.svelte` or `src/app/services.ts`. They are outside `src/routes` and `src/ui` on purpose.

- [ ] **Step 5: Manual check against dockerized Kodi**

Run: `mise run kodi:up sample` (if not running), then `mise run dev`, and open the printed URL.
Expected: the dark shell with the "Alben" placeholder and a tab bar. The connection banner appears briefly and then disappears. In the devtools console, `JSON.parse(localStorage.getItem('mc.connection') ?? '{}')` returns `{}`. Stop Kodi (`mise run kodi:down`): the banner shows "Verbindung zu Kodi wird hergestellt …", and after about 30 s the offline card appears. Start Kodi again: the card disappears without a reload.

- [ ] **Step 6: Commit**

```bash
git add -A src tests
git commit -m "feat(app): composition root, services context and app shell" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 18: Albums screen (grid, sort, A–Z)

Before starting, invoke `modern-web-guidance:modern-web-guidance` for responsive CSS grids with `auto-fill` and `scroll-margin`.

**Files:**
- Create: `src/routes/albums-grid.ts`
- Modify: `src/routes/Albums.svelte` (replace the placeholder)
- Test: `tests/unit/routes/albums-grid.test.ts`

**Interfaces:**
- Consumes: `getServices` (Task 17), `AlbumSummary`, `compareKeys`, `indexLetter` (Task 9), `placeholderFor` (Task 8), `hrefFor` (Task 14), `AlbumTile`, `AlphabetScrubber` (Task 16).
- Produces:
  ```ts
  type AlbumSort = 'title' | 'artist';
  const SORT_STORAGE_KEY = 'mc.albums.sort';
  function sortAlbums(albums: readonly AlbumSummary[], sort: AlbumSort): AlbumSummary[];
  function letterAnchors(sorted: readonly AlbumSummary[], sort: AlbumSort): Map<string, AlbumId>; // insertion order = display order
  function tileDomId(id: AlbumId): string;
  function loadSort(storage: Storage): AlbumSort; function saveSort(storage: Storage, sort: AlbumSort): void;
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/routes/albums-grid.test.ts`:
```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { kodiAlbumId } from '../../../src/lib/library/ids';
import { sortKey } from '../../../src/lib/library/sort';
import type { AlbumSummary } from '../../../src/lib/library/types';
import {
  letterAnchors,
  loadSort,
  saveSort,
  sortAlbums,
  SORT_STORAGE_KEY,
  tileDomId,
} from '../../../src/routes/albums-grid';

function album(id: number, title: string, artist: string, year?: number): AlbumSummary {
  return {
    id: kodiAlbumId(id),
    title,
    displayArtist: artist,
    year,
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
  };
}

const albums = [
  album(1, 'Zwei Seiten', 'Testband'),
  album(2, 'Abbey Road', 'The Beatles'),
  album(3, '20 Jahre Bravo Hits', 'Various Artists'),
  album(4, 'Über den Wolken', 'Reinhard Mey'),
  album(5, 'Arrival', 'ABBA', 1976),
  album(6, 'Voulez-Vous', 'ABBA', 1979),
];

describe('sortAlbums', () => {
  it('sorts by title key (digits first, umlauts folded)', () => {
    expect(sortAlbums(albums, 'title').map((a) => a.title)).toEqual([
      '20 Jahre Bravo Hits',
      'Abbey Road',
      'Arrival',
      'Über den Wolken',
      'Voulez-Vous',
      'Zwei Seiten',
    ]);
  });

  it('sorts by artist (articles ignored), then year, then title', () => {
    expect(sortAlbums(albums, 'artist').map((a) => a.title)).toEqual([
      'Arrival',
      'Voulez-Vous',
      'Abbey Road',
      'Über den Wolken',
      'Zwei Seiten',
      '20 Jahre Bravo Hits',
    ]);
  });

  it('does not mutate the input', () => {
    const copy = [...albums];
    sortAlbums(albums, 'title');
    expect(albums).toEqual(copy);
  });
});

describe('letterAnchors', () => {
  it('maps each letter to the first album of its group, in display order', () => {
    const sorted = sortAlbums(albums, 'title');
    expect([...letterAnchors(sorted, 'title').entries()]).toEqual([
      ['#', 'k:3'],
      ['A', 'k:2'],
      ['U', 'k:4'],
      ['V', 'k:6'],
      ['Z', 'k:1'],
    ]);
  });

  it('uses artist keys when sorted by artist', () => {
    const sorted = sortAlbums(albums, 'artist');
    expect([...letterAnchors(sorted, 'artist').keys()]).toEqual(['A', 'B', 'R', 'T', 'V']);
  });
});

describe('sort persistence', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to title and round-trips', () => {
    expect(loadSort(localStorage)).toBe('title');
    saveSort(localStorage, 'artist');
    expect(loadSort(localStorage)).toBe('artist');
    localStorage.setItem(SORT_STORAGE_KEY, 'bogus');
    expect(loadSort(localStorage)).toBe('title');
  });
});

describe('tileDomId', () => {
  it('produces a valid, stable DOM id', () => {
    expect(tileDomId(kodiAlbumId(12))).toBe('album-k-12');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/routes/albums-grid.test.ts`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement the grid logic**

`src/routes/albums-grid.ts`:
```ts
import type { AlbumId } from '../lib/library/ids';
import { compareKeys, indexLetter } from '../lib/library/sort';
import type { AlbumSummary } from '../lib/library/types';

export type AlbumSort = 'title' | 'artist';

export const SORT_STORAGE_KEY = 'mc.albums.sort';

export function sortAlbums(albums: readonly AlbumSummary[], sort: AlbumSort): AlbumSummary[] {
  return [...albums].sort((a, b) =>
    sort === 'title'
      ? compareKeys(a.sortTitle, b.sortTitle) || compareKeys(a.sortArtist, b.sortArtist)
      : compareKeys(a.sortArtist, b.sortArtist) ||
        (a.year ?? 0) - (b.year ?? 0) ||
        compareKeys(a.sortTitle, b.sortTitle),
  );
}

export function letterAnchors(
  sorted: readonly AlbumSummary[],
  sort: AlbumSort,
): Map<string, AlbumId> {
  const anchors = new Map<string, AlbumId>();
  for (const album of sorted) {
    const letter = indexLetter(sort === 'title' ? album.sortTitle : album.sortArtist);
    if (!anchors.has(letter)) anchors.set(letter, album.id);
  }
  return anchors;
}

export function tileDomId(id: AlbumId): string {
  return `album-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function loadSort(storage: Storage): AlbumSort {
  return storage.getItem(SORT_STORAGE_KEY) === 'artist' ? 'artist' : 'title';
}

export function saveSort(storage: Storage, sort: AlbumSort): void {
  storage.setItem(SORT_STORAGE_KEY, sort);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/routes/albums-grid.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement the screen**

`src/routes/Albums.svelte`:
```svelte
<script lang="ts">
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlbumTile from '../ui/AlbumTile.svelte';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import {
    letterAnchors,
    loadSort,
    saveSort,
    sortAlbums,
    tileDomId,
    type AlbumSort,
  } from './albums-grid';

  const { albums, artwork, connection } = getServices();

  let sort = $state<AlbumSort>(loadSort(localStorage));
  const sorted = $derived(albums.items ? sortAlbums(albums.items, sort) : []);
  const anchors = $derived(letterAnchors(sorted, sort));
  const anchorIds = $derived(new Set(anchors.values()));

  $effect(() => {
    // Only the connection status should re-trigger loading, not the list's own state.
    if (connection.status === 'connected') untrack(() => void albums.ensureLoaded());
  });

  function setSort(next: AlbumSort) {
    sort = next;
    saveSort(localStorage, next);
  }

  function jump(letter: string) {
    const id = anchors.get(letter);
    if (id) document.getElementById(tileDomId(id))?.scrollIntoView({ block: 'start' });
  }
</script>

<header>
  <h1>{m.albums_title()}</h1>
  <div class="sort" role="group" aria-label={m.albums_sort_label()}>
    <button type="button" aria-pressed={sort === 'title'} onclick={() => setSort('title')}>
      {m.albums_sort_title()}
    </button>
    <button type="button" aria-pressed={sort === 'artist'} onclick={() => setSort('artist')}>
      {m.albums_sort_artist()}
    </button>
  </div>
</header>

{#if albums.error && !albums.items}
  <div class="message">
    <p>{m.albums_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void albums.refresh()}>
      {m.retry()}
    </button>
  </div>
{:else if albums.items && albums.items.length === 0}
  <div class="message">
    <h2>{m.albums_empty_title()}</h2>
    <p>{m.albums_empty_body()}</p>
  </div>
{:else}
  <ul class="grid">
    {#each sorted as album (album.id)}
      <li id={anchorIds.has(album.id) ? tileDomId(album.id) : undefined}>
        <AlbumTile
          href={hrefFor({ name: 'album', id: album.id })}
          title={album.title}
          artist={album.displayArtist}
          coverSrc={artwork(album.artwork)}
          placeholder={placeholderFor(album.title)}
        />
      </li>
    {/each}
  </ul>
  {#if anchors.size > 1}
    <AlphabetScrubber letters={[...anchors.keys()]} onselect={jump} />
  {/if}
{/if}

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  h1 {
    margin: 0;
    font-size: var(--text-xl);
  }
  .sort {
    display: flex;
    padding: 2px;
    border-radius: 999px;
    background: var(--color-surface);
  }
  .sort button {
    min-height: 40px;
    padding: 0 var(--space-4);
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }
  .sort button[aria-pressed='true'] {
    background: var(--color-surface-2);
    color: var(--color-text);
    font-weight: 600;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(150px, 42vw), 1fr));
    gap: var(--space-5) var(--space-4);
    margin: 0;
    /* room for the A–Z scrubber */
    padding: 0 var(--space-5) 0 0;
    list-style: none;
  }
  li {
    scroll-margin-top: calc(var(--safe-top) + var(--space-4));
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
```

- [ ] **Step 6: Verify against dockerized Kodi**

Run: `npx vitest run && npm run check && npm run lint`, then `mise run dev`.
Expected: all green. In the browser (use the devtools iPhone and iPad presets):
- The grid shows the sample albums with covers. "Ohne Cover" shows initials.
- There are 2 columns on iPhone and at least 4 on iPad.
- Switching to "Interpret" reorders the grid and survives a reload.
- Dragging the A–Z strip jumps to "#", "A", … and shows the big letter.
- The split "Hits der 70er Vol. 2" appears several times. That is expected in phase 1.

- [ ] **Step 7: Commit**

```bash
git add src/routes tests/unit/routes
git commit -m "feat(albums): album grid with sort and A–Z scrubber" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 19: Album detail screen

**Files:**
- Create: `src/routes/album-view.ts`
- Modify: `src/routes/Album.svelte` (replace the placeholder)
- Test: `tests/unit/routes/album-view.test.ts`

**Interfaces:**
- Consumes: `getServices`, `AlbumDetail`, `Track`, `trackCount`, `withErrorToast`, `TrackRow`, `Cover`, `IconButton`, `formatDuration`.
- Produces:
  ```ts
  function groupByDisc(tracks: readonly Track[]): { disc: number; tracks: Track[] }[];
  function trackArtistLabel(track: Track, album: AlbumDetail): string | undefined; // only if it differs
  function randomStartIndex(count: number, random?: () => number): number;
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/routes/album-view.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { AlbumDetail, Track } from '../../../src/lib/library/types';
import { groupByDisc, randomStartIndex, trackArtistLabel } from '../../../src/routes/album-view';

function track(id: number, disc: number, artist = 'Testband'): Track {
  return {
    id: kodiTrackId(id),
    title: `T${id}`,
    displayArtist: artist,
    albumId: kodiAlbumId(1),
    disc,
    trackNumber: id,
    duration: 60,
  };
}

const album = { displayArtist: 'Testband' } as AlbumDetail;

describe('groupByDisc', () => {
  it('groups consecutive tracks by disc, preserving order', () => {
    const groups = groupByDisc([track(1, 1), track(2, 1), track(3, 2)]);
    expect(groups.map((g) => [g.disc, g.tracks.map((t) => t.title)])).toEqual([
      [1, ['T1', 'T2']],
      [2, ['T3']],
    ]);
  });

  it('returns no groups for no tracks', () => {
    expect(groupByDisc([])).toEqual([]);
  });
});

describe('trackArtistLabel', () => {
  it('hides the artist when it matches the album artist', () => {
    expect(trackArtistLabel(track(1, 1), album)).toBeUndefined();
  });

  it('shows the artist on compilations', () => {
    const compilation = { displayArtist: 'Various Artists' } as AlbumDetail;
    expect(trackArtistLabel(track(1, 1, 'ABBA'), compilation)).toBe('ABBA');
  });

  it('hides empty artists', () => {
    expect(trackArtistLabel(track(1, 1, ''), album)).toBeUndefined();
  });
});

describe('randomStartIndex', () => {
  it('stays in range', () => {
    expect(randomStartIndex(5, () => 0)).toBe(0);
    expect(randomStartIndex(5, () => 0.999)).toBe(4);
    expect(randomStartIndex(0, () => 0.5)).toBe(0);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/routes/album-view.test.ts`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement the view helpers**

`src/routes/album-view.ts`:
```ts
import type { AlbumDetail, Track } from '../lib/library/types';

export function groupByDisc(tracks: readonly Track[]): { disc: number; tracks: Track[] }[] {
  const groups: { disc: number; tracks: Track[] }[] = [];
  for (const track of tracks) {
    const last = groups.at(-1);
    if (last && last.disc === track.disc) last.tracks.push(track);
    else groups.push({ disc: track.disc, tracks: [track] });
  }
  return groups;
}

export function trackArtistLabel(track: Track, album: AlbumDetail): string | undefined {
  return track.displayArtist && track.displayArtist !== album.displayArtist
    ? track.displayArtist
    : undefined;
}

export function randomStartIndex(count: number, random: () => number = Math.random): number {
  return count > 0 ? Math.min(count - 1, Math.floor(random() * count)) : 0;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/routes/album-view.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement the screen**

`src/routes/Album.svelte`:
```svelte
<script lang="ts">
  import { ChevronLeft, Play, Shuffle } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m, trackCount } from '../lib/i18n';
  import type { AlbumId } from '../lib/library/ids';
  import type { AlbumDetail } from '../lib/library/types';
  import Cover from '../ui/Cover.svelte';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import TrackRow from '../ui/TrackRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { groupByDisc, randomStartIndex, trackArtistLabel } from './album-view';

  let { id }: { id: AlbumId } = $props();

  const { library, playback, player, artwork, connection, router } = getServices();

  let album = $state<AlbumDetail | null>(null);
  let error = $state<Error | null>(null);
  let loading = $state(false);
  const canControl = $derived(connection.status === 'connected');

  async function load() {
    loading = true;
    error = null;
    try {
      album = await library.getAlbum(id);
    } catch (cause) {
      error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    if (connection.status === 'connected' && !album && !loading && !error) void load();
  });

  function play(index: number, shuffled = false) {
    const tracks = album?.tracks;
    if (!tracks) return;
    void withErrorToast(
      () => playback.playTracks(tracks, index, { shuffled }),
      m.toast_playback_failed(),
    );
  }

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'albums' });
  }
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
</div>

{#if error}
  <div class="message">
    <p>{m.album_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void load()}>{m.retry()}</button>
  </div>
{:else if album}
  <header>
    <Cover
      src={artwork(album.artwork)}
      placeholder={placeholderFor(album.title)}
      alt=""
      size="hero"
    />
    <h1>{album.title}</h1>
    <p class="artist">{album.displayArtist}</p>
    <p class="meta">
      {[album.year, trackCount(album.tracks.length), formatDuration(album.totalDuration)]
        .filter(Boolean)
        .join(' · ')}
    </p>
    <div class="actions">
      <button type="button" class="button primary" disabled={!canControl} onclick={() => play(0)}>
        <Play size={20} aria-hidden="true" />
        {m.album_play()}
      </button>
      <button
        type="button"
        class="button"
        disabled={!canControl}
        onclick={() => play(randomStartIndex(album?.tracks.length ?? 0), true)}
      >
        <Shuffle size={20} aria-hidden="true" />
        {m.album_shuffle()}
      </button>
    </div>
  </header>

  {#each groupByDisc(album.tracks) as group (group.disc)}
    {#if album.discCount > 1}
      <h2 class="disc">{m.album_disc({ number: group.disc })}</h2>
    {/if}
    <ol class="tracks">
      {#each group.tracks as track (track.id)}
        <li>
          <TrackRow
            number={track.trackNumber}
            title={track.title}
            artist={trackArtistLabel(track, album)}
            duration={track.duration}
            playing={player.item?.trackId === track.id}
            disabled={!canControl}
            onplay={() => play(album?.tracks.indexOf(track) ?? 0)}
          />
        </li>
      {/each}
    </ol>
  {/each}
{/if}

<style>
  .topbar {
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  header {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-5);
    text-align: center;
  }
  h1 {
    margin: var(--space-4) 0 0;
    font-size: var(--text-xl);
  }
  .artist {
    margin: 0;
    color: var(--color-accent);
    font-size: var(--text-l);
  }
  .meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .actions {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  .disc {
    margin: var(--space-5) 0 var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .tracks {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
  }
  @media (min-width: 900px) {
    header {
      grid-template-columns: auto 1fr;
      justify-items: start;
      text-align: start;
    }
    header :global(.cover) {
      grid-row: span 5;
      width: 280px;
      margin-right: var(--space-5);
    }
  }
</style>
```

- [ ] **Step 6: Verify against dockerized Kodi**

Run: `npx vitest run && npm run check && npm run lint`, then `mise run dev`.
Expected: all green.
- Open "Zwei Seiten". It shows "CD 1" and "CD 2" headings and 5 tracks, and no track artists.
- Open "Kuschelrock 5". Each track shows its artist.
- Tap "Dritter Titel". Kodi starts playing it, which you can check with `docker compose --profile sample logs kodi-sample | tail`, and the mini-player appears with the title.
- The row is highlighted.
- "Zufällig" starts shuffled playback.

- [ ] **Step 7: Commit**

```bash
git add src/routes tests/unit/routes
git commit -m "feat(album): album detail with disc grouping, play and shuffle" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 20: Now Playing sheet

**Files:**
- Modify: `src/routes/NowPlaying.svelte` (replace the placeholder)

**Interfaces:**
- Consumes: `getServices`, `positionAt` (Task 11), `Sheet`, `Slider`, `IconButton`, `Cover`, `formatDuration`, `withErrorToast`, `m`.
- Produces: `NowPlaying { open: boolean; onclose: () => void }` with the accessible names used by E2E (Task 23):
  - a dialog named "Läuft gerade"
  - buttons "Abspielen"/"Pause", "Nächster Titel", "Vorheriger Titel", "Zufallswiedergabe", "Wiederholen: …", "Leiser", "Lauter", "Stumm", "Schließen"
  - a slider named "Position"

- [ ] **Step 1: Implement the sheet**

`src/routes/NowPlaying.svelte`:
```svelte
<script lang="ts">
  import {
    ChevronDown,
    Pause,
    Play,
    Repeat,
    Repeat1,
    Shuffle,
    SkipBack,
    SkipForward,
    Volume1,
    Volume2,
    VolumeX,
  } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { positionAt } from '../lib/player/position';
  import Cover from '../ui/Cover.svelte';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import Sheet from '../ui/Sheet.svelte';
  import Slider from '../ui/Slider.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  const { player, playback, artwork, connection, router } = getServices();

  let now = $state(Date.now());
  let preview = $state<number | null>(null);

  $effect(() => {
    if (!open) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(timer);
  });

  const duration = $derived(player.clock.duration);
  const position = $derived(preview ?? positionAt(player.clock, now));
  const disabled = $derived(connection.status !== 'connected' || player.item === null);
  const repeatLabel = $derived(
    player.repeat === 'all'
      ? m.player_repeat_all()
      : player.repeat === 'one'
        ? m.player_repeat_one()
        : m.player_repeat_off(),
  );

  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }

  function openAlbum() {
    const albumId = player.item?.albumId;
    if (!albumId) return;
    onclose();
    router.navigate({ name: 'album', id: albumId });
  }
</script>

<Sheet {open} label={m.now_playing()} {onclose}>
  <div class="now-playing">
    <div class="top">
      <IconButton label={m.close()} onclick={onclose}><ChevronDown /></IconButton>
    </div>

    {#if player.item}
      <div class="art">
        <Cover
          src={artwork(player.item.artwork)}
          placeholder={placeholderFor(player.item.album || player.item.title)}
          size="hero"
        />
      </div>

      <div class="info">
        <h2>{player.item.title}</h2>
        <p class="artist">{player.item.artist}</p>
        {#if player.item.albumId}
          <button type="button" class="album" onclick={openAlbum}>{player.item.album}</button>
        {:else if player.item.album}
          <p class="album">{player.item.album}</p>
        {/if}
      </div>

      <div class="seek">
        <Slider
          value={Math.floor(position)}
          max={Math.floor(duration)}
          label={m.player_seek()}
          {disabled}
          onpreview={(value) => (preview = value)}
          oncommit={(value) => act(() => playback.seek(value))}
        />
        <div class="times">
          <span>{formatDuration(position)}</span>
          <span>-{formatDuration(Math.max(0, duration - position))}</span>
        </div>
      </div>

      <div class="transport">
        <IconButton
          label={m.player_shuffle()}
          pressed={player.shuffled}
          {disabled}
          onclick={() => act(() => playback.setShuffle(!player.shuffled))}
        >
          <Shuffle />
        </IconButton>
        <IconButton
          label={m.player_previous()}
          size="l"
          {disabled}
          onclick={() => act(() => playback.previous())}
        >
          <SkipBack />
        </IconButton>
        <IconButton
          label={player.playing ? m.player_pause() : m.player_play()}
          size="xl"
          variant="filled"
          {disabled}
          onclick={() => act(() => playback.togglePause())}
        >
          {#if player.playing}<Pause />{:else}<Play />{/if}
        </IconButton>
        <IconButton
          label={m.player_next()}
          size="l"
          {disabled}
          onclick={() => act(() => playback.next())}
        >
          <SkipForward />
        </IconButton>
        <IconButton
          label={repeatLabel}
          pressed={player.repeat !== 'off'}
          {disabled}
          onclick={() => act(() => playback.cycleRepeat(player.repeat))}
        >
          {#if player.repeat === 'one'}<Repeat1 />{:else}<Repeat />{/if}
        </IconButton>
      </div>

      <div class="volume">
        <IconButton
          label={m.player_mute()}
          pressed={player.muted}
          disabled={connection.status !== 'connected'}
          onclick={() => act(() => playback.toggleMute())}
        >
          <VolumeX />
        </IconButton>
        <IconButton
          label={m.player_volume_down()}
          disabled={connection.status !== 'connected'}
          onclick={() => act(() => playback.volumeDown())}
        >
          <Volume1 />
        </IconButton>
        <IconButton
          label={m.player_volume_up()}
          disabled={connection.status !== 'connected'}
          onclick={() => act(() => playback.volumeUp())}
        >
          <Volume2 />
        </IconButton>
      </div>
    {:else}
      <p class="idle">{m.nothing_playing()}</p>
    {/if}
  </div>
</Sheet>

<style>
  .now-playing {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
    max-width: 520px;
    margin: 0 auto;
    padding: 0 var(--space-5) var(--space-5);
  }
  .top {
    margin-left: calc(var(--space-3) * -1);
  }
  .art {
    display: grid;
    place-items: center;
  }
  .info {
    min-width: 0;
  }
  h2 {
    margin: 0;
    overflow: hidden;
    font-size: var(--text-l);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .artist,
  .album {
    margin: 2px 0 0;
    overflow: hidden;
    color: var(--color-text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button.album {
    display: block;
    max-width: 100%;
    min-height: 32px;
    padding: 0;
    border: none;
    background: none;
    color: var(--color-accent);
    text-align: start;
    cursor: pointer;
  }
  .times {
    display: flex;
    justify-content: space-between;
    margin-top: -8px;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-variant-numeric: tabular-nums;
  }
  .transport,
  .volume {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .volume {
    justify-content: center;
    gap: var(--space-5);
  }
  .idle {
    margin-top: 30vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
```

- [ ] **Step 2: Verify**

Run: `npm run check && npm run lint && npx vitest run`, then `mise run dev`.
Expected: all green.
- Play "Zwei Seiten" → "Dritter Titel" and tap the mini-player. The sheet slides up and shows the cover, title, "Testband" and "Zwei Seiten".
- The time advances every second.
- Pause stops the counter, and Play resumes it.
- Next shows "Vierter Titel".
- Dragging the slider updates the elapsed label, and releasing it seeks (the counter jumps).
- Shuffle and repeat toggles highlight after Kodi confirms them.
- Swiping down on the grabber closes the sheet.
- Tapping the album name closes the sheet and opens the album.

- [ ] **Step 3: Commit**

```bash
git add src/routes/NowPlaying.svelte
git commit -m "feat(now-playing): full-screen player sheet with seek, transport and volume" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 21: Settings screen

**Files:**
- Create: `src/routes/settings-form.ts`
- Modify: `src/routes/Settings.svelte` (replace the placeholder)
- Test: `tests/unit/routes/settings-form.test.ts`

**Interfaces:**
- Consumes: `getServices`, `resolveEndpoints`, `probeKodi`, `ConnectionOverrides` (Task 6), `currentLanguageChoice`, `chooseLanguage` (Task 13), `withErrorToast`.
- Produces:
  ```ts
  type OverridesForm = { host: string; httpPort: string; wsPort: string };
  function formFromOverrides(overrides: ConnectionOverrides): OverridesForm;
  function overridesFromForm(form: OverridesForm):
    | { ok: true; value: ConnectionOverrides }
    | { ok: false; field: 'httpPort' | 'wsPort' };
  ```
  Accessible names used by E2E: the buttons "Bibliothek aktualisieren" and "Bibliothek bereinigen", and the status text "Wird aktualisiert …".

- [ ] **Step 1: Write the failing tests**

`tests/unit/routes/settings-form.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { formFromOverrides, overridesFromForm } from '../../../src/routes/settings-form';

describe('settings form', () => {
  it('maps overrides to strings', () => {
    expect(formFromOverrides({})).toEqual({ host: '', httpPort: '', wsPort: '' });
    expect(formFromOverrides({ host: 'pi', httpPort: 8080, wsPort: 9090 })).toEqual({
      host: 'pi',
      httpPort: '8080',
      wsPort: '9090',
    });
  });

  it('parses a filled form', () => {
    expect(overridesFromForm({ host: ' pi ', httpPort: '8081', wsPort: '9091' })).toEqual({
      ok: true,
      value: { host: 'pi', httpPort: 8081, wsPort: 9091 },
    });
  });

  it('omits empty fields', () => {
    expect(overridesFromForm({ host: '', httpPort: '', wsPort: '' })).toEqual({ ok: true, value: {} });
  });

  it.each([
    [{ host: '', httpPort: 'abc', wsPort: '' }, 'httpPort'],
    [{ host: '', httpPort: '', wsPort: '70000' }, 'wsPort'],
    [{ host: '', httpPort: '0', wsPort: '' }, 'httpPort'],
    [{ host: '', httpPort: '80.5', wsPort: '' }, 'httpPort'],
  ] as const)('rejects invalid ports %j', (form, field) => {
    expect(overridesFromForm(form)).toEqual({ ok: false, field });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/routes/settings-form.test.ts`
Expected: FAIL, because the module cannot be resolved.

- [ ] **Step 3: Implement the form helpers**

`src/routes/settings-form.ts`:
```ts
import type { ConnectionOverrides } from '../lib/connection/endpoints';

export type OverridesForm = { host: string; httpPort: string; wsPort: string };

export function formFromOverrides(overrides: ConnectionOverrides): OverridesForm {
  return {
    host: overrides.host ?? '',
    httpPort: overrides.httpPort?.toString() ?? '',
    wsPort: overrides.wsPort?.toString() ?? '',
  };
}

function parsePort(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const port = Number(trimmed);
  return port >= 1 && port <= 65535 ? port : 'invalid';
}

export function overridesFromForm(
  form: OverridesForm,
): { ok: true; value: ConnectionOverrides } | { ok: false; field: 'httpPort' | 'wsPort' } {
  const value: ConnectionOverrides = {};
  const host = form.host.trim();
  if (host) value.host = host;
  const httpPort = parsePort(form.httpPort);
  if (httpPort === 'invalid') return { ok: false, field: 'httpPort' };
  if (httpPort !== null) value.httpPort = httpPort;
  const wsPort = parsePort(form.wsPort);
  if (wsPort === 'invalid') return { ok: false, field: 'wsPort' };
  if (wsPort !== null) value.wsPort = wsPort;
  return { ok: true, value };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/routes/settings-form.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement the screen**

`src/routes/Settings.svelte`:
```svelte
<script lang="ts">
  import { getServices } from '../app/context';
  import { resolveEndpoints } from '../lib/connection/endpoints';
  import { probeKodi } from '../lib/connection/probe';
  import {
    chooseLanguage,
    currentLanguageChoice,
    m,
    type LanguageChoice,
  } from '../lib/i18n';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { formFromOverrides, overridesFromForm } from './settings-form';

  const services = getServices();
  const { connection, maintenance } = services;

  let form = $state(formFromOverrides(services.overrides));
  let invalidField = $state<'httpPort' | 'wsPort' | null>(null);
  let test = $state<
    { state: 'idle' } | { state: 'testing' } | { state: 'ok'; version: string } | { state: 'failed'; error: string }
  >({ state: 'idle' });
  let kodiVersion = $state<string | null>(null);
  const language = currentLanguageChoice(localStorage);

  $effect(() => {
    if (connection.status === 'connected') {
      services.describeKodi().then(
        (version) => (kodiVersion = version),
        () => {},
      );
    }
  });

  function parsed() {
    const result = overridesFromForm(form);
    invalidField = result.ok ? null : result.field;
    return result.ok ? result.value : null;
  }

  async function runTest() {
    const overrides = parsed();
    if (!overrides) return;
    test = { state: 'testing' };
    const { httpRpcUrl } = resolveEndpoints(location, overrides, import.meta.env.DEV);
    try {
      test = { state: 'ok', version: await probeKodi(httpRpcUrl) };
    } catch (error) {
      test = { state: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const overrides = parsed();
    if (overrides) services.saveOverrides(overrides);
  }

  function clean() {
    if (confirm(m.settings_clean_confirm())) {
      void withErrorToast(() => maintenance.startClean(), m.toast_action_failed());
    }
  }
</script>

<h1>{m.settings_title()}</h1>

<section>
  <h2>{m.settings_library()}</h2>
  <div class="row">
    <button
      type="button"
      class="button"
      disabled={maintenance.busy || connection.status !== 'connected'}
      onclick={() => void withErrorToast(() => maintenance.startScan(), m.toast_action_failed())}
    >
      {m.settings_scan()}
    </button>
    <button
      type="button"
      class="button"
      disabled={maintenance.busy || connection.status !== 'connected'}
      onclick={clean}
    >
      {m.settings_clean()}
    </button>
  </div>
  {#if maintenance.status !== 'idle'}
    <p class="status" role="status">
      <span class="spinner" aria-hidden="true"></span>
      {maintenance.status === 'scanning' ? m.settings_scanning() : m.settings_cleaning()}
    </p>
  {/if}
</section>

<section>
  <h2>{m.settings_connection()}</h2>
  <dl>
    <dt>{m.settings_mode()}</dt>
    <dd>
      {connection.mode === 'websocket'
        ? m.settings_mode_websocket()
        : connection.mode === 'http'
          ? m.settings_mode_http()
          : m.settings_mode_none()}
    </dd>
  </dl>
  {#if connection.mode === 'http'}
    <p class="hint">{m.settings_mode_http_hint()}</p>
  {/if}

  <form onsubmit={save}>
    <label>
      <span>{m.settings_host()}</span>
      <input
        type="text"
        inputmode="url"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        placeholder={location.hostname}
        bind:value={form.host}
      />
      <small>{m.settings_host_hint()}</small>
    </label>
    <div class="ports">
      <label>
        <span>{m.settings_http_port()}</span>
        <input
          type="text"
          inputmode="numeric"
          placeholder="8080"
          aria-invalid={invalidField === 'httpPort'}
          bind:value={form.httpPort}
        />
      </label>
      <label>
        <span>{m.settings_ws_port()}</span>
        <input
          type="text"
          inputmode="numeric"
          placeholder="9090"
          aria-invalid={invalidField === 'wsPort'}
          bind:value={form.wsPort}
        />
      </label>
    </div>
    {#if invalidField}
      <p class="error" role="alert">{m.settings_invalid_port()}</p>
    {/if}
    <div class="row">
      <button type="button" class="button" onclick={() => void runTest()} disabled={test.state === 'testing'}>
        {test.state === 'testing' ? m.settings_testing() : m.settings_test()}
      </button>
      <button type="submit" class="button primary">{m.settings_save()}</button>
    </div>
    {#if test.state === 'ok'}
      <p class="ok" role="status">{m.settings_test_ok({ version: test.version })}</p>
    {:else if test.state === 'failed'}
      <p class="error" role="alert">{m.settings_test_failed({ error: test.error })}</p>
    {/if}
  </form>
</section>

<section>
  <h2>{m.settings_language()}</h2>
  <select
    aria-label={m.settings_language()}
    value={language}
    onchange={(event) => chooseLanguage(event.currentTarget.value as LanguageChoice)}
  >
    <option value="auto">{m.settings_language_auto()}</option>
    <option value="de">Deutsch</option>
    <option value="en">English</option>
  </select>
</section>

<section>
  <h2>{m.settings_about()}</h2>
  <dl>
    <dt>{m.settings_app_version()}</dt>
    <dd>{__APP_VERSION__}</dd>
    <dt>{m.settings_kodi_version()}</dt>
    <dd>{kodiVersion ?? '–'}</dd>
  </dl>
</section>

<style>
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
  }
  section {
    display: grid;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-l);
    background: var(--color-surface);
  }
  h2 {
    margin: 0;
    font-size: var(--text-m);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  form {
    display: grid;
    gap: var(--space-3);
  }
  label {
    display: grid;
    gap: var(--space-1);
  }
  label span {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  input,
  select {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    font-size: 1rem; /* ≥16px prevents iOS zoom on focus */
  }
  input[aria-invalid='true'] {
    border-color: var(--color-danger);
  }
  small,
  .hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .ports {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2) var(--space-4);
    margin: 0;
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
  }
  .status {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
  }
  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--color-text-muted);
    border-top-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .ok {
    margin: 0;
    color: var(--color-accent);
  }
  .error {
    margin: 0;
    color: var(--color-danger);
  }
</style>
```

- [ ] **Step 6: Verify**

Run: `npx vitest run && npm run check && npm run lint`, then `mise run dev` and open `#/settings`.
Expected: all green.
- Connection type shows "WebSocket (live)".
- "Verbindung testen" with empty fields shows "Verbunden mit Kodi 21.x".
- Entering port `abc` shows the port error.
- "Bibliothek aktualisieren" shows the spinner with "Wird aktualisiert …" until Kodi reports that the scan finished.
- Run `mise run kodi:scan` from a terminal while the page is open. The status appears for that external scan too.
- "Bibliothek bereinigen" asks for confirmation first.
- Switching the language to English reloads the page in English.
- App version shows `0.1.0`, and Kodi version shows `Kodi 21.x`.

- [ ] **Step 7: Commit**

```bash
git add src/routes tests/unit/routes
git commit -m "feat(settings): connection overrides, library scan/clean, language, about" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 22: Home-screen web app, addon packaging and deploy docs

**Files:**
- Create: `tools/icons/generate.py`, `public/manifest.webmanifest`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/apple-touch-icon.png`, `addon/icon.png` (all generated), `addon/addon.xml.template`, `scripts/addon-xml.mjs`, `scripts/write-addon-xml.mjs`, `scripts/package.mjs`, `docs/deploy.md`
- Modify: `index.html` (add the manifest and Apple meta tags), `package.json` (`build` script), `mise.toml` (tasks `icons:generate`, `package`)
- Test: `tests/unit/scripts/addon-xml.test.ts`

**Interfaces:**
- Consumes: the `addon.xml` format recorded in Task 3, Step 5.
- Produces: `renderAddonXml(template: string, version: string): string` (in `scripts/addon-xml.mjs`). `npm run build` writes `dist/addon.xml` and `dist/icon.png`. `mise run package` writes `webinterface.musiccontrol-<version>.zip`, whose top-level folder is `webinterface.musiccontrol/`.

- [ ] **Step 1: Write the failing test for the addon.xml renderer**

`tests/unit/scripts/addon-xml.test.ts`:
```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderAddonXml } from '../../../scripts/addon-xml.mjs';

const template = readFileSync('addon/addon.xml.template', 'utf8');

describe('renderAddonXml', () => {
  it('fills in the version', () => {
    const xml = renderAddonXml(template, '1.2.3');
    expect(xml).toContain('id="webinterface.musiccontrol"');
    expect(xml).toContain('version="1.2.3"');
    expect(xml).not.toContain('@VERSION@');
    expect(xml).toContain('point="xbmc.gui.webinterface"');
  });

  it('rejects non-semver versions (Kodi requires x.y.z)', () => {
    expect(() => renderAddonXml(template, '1.2')).toThrow(/version/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/unit/scripts`
Expected: FAIL. `addon/addon.xml.template` / `scripts/addon-xml.mjs` do not exist.

- [ ] **Step 3: Write the template and renderer**

`addon/addon.xml.template`. Check the `import` version and the extension attributes against what you recorded in Task 3, Step 5, and use Kodi's values where they differ:
```xml
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<addon id="webinterface.musiccontrol" version="@VERSION@" name="MusicControl" provider-name="Max Teegen">
  <requires>
    <import addon="xbmc.webinterface" version="1.0.0"/>
  </requires>
  <extension point="xbmc.gui.webinterface" type="static" library="index.html"/>
  <extension point="xbmc.addon.metadata">
    <summary lang="de_DE">Touch-freundliche Musik-Weboberfläche</summary>
    <summary lang="en_GB">Touch-friendly music web interface</summary>
    <description lang="de_DE">Musikbibliothek durchsuchen und Wiedergabe steuern – optimiert für iPhone und iPad.</description>
    <description lang="en_GB">Browse the music library and control playback – optimised for iPhone and iPad.</description>
    <platform>all</platform>
    <assets>
      <icon>icon.png</icon>
    </assets>
  </extension>
</addon>
```

`scripts/addon-xml.mjs`:
```js
/**
 * @param {string} template
 * @param {string} version
 * @returns {string}
 */
export function renderAddonXml(template, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Kodi addon version must be x.y.z, got "${version}"`);
  }
  return template.replaceAll('@VERSION@', version);
}
```

Add `scripts/addon-xml.d.mts` so the TypeScript test can import it:
```ts
export function renderAddonXml(template: string, version: string): string;
```

Add `"scripts/**/*.d.mts"` to the `include` array of `tsconfig.json`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/unit/scripts`
Expected: PASS.

- [ ] **Step 5: Generate the icons**

`tools/icons/generate.py`:
```python
# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=11.0"]
# ///
"""Render app and addon icons (coral tile with a stylised record)."""

from pathlib import Path

from PIL import Image, ImageDraw

ACCENT = (255, 107, 90)
DARK = (15, 15, 18)
WHITE = (242, 242, 245)

TARGETS = {
    "public/icons/icon-192.png": 192,
    "public/icons/icon-512.png": 512,
    "public/icons/apple-touch-icon.png": 180,
    "addon/icon.png": 256,
}


def render(size: int) -> Image.Image:
    scale = 4
    s = size * scale
    image = Image.new("RGB", (s, s), ACCENT)
    draw = ImageDraw.Draw(image)
    c = s / 2
    r = s * 0.34
    draw.ellipse((c - r, c - r, c + r, c + r), fill=DARK)
    for ring in (0.27, 0.21):
        rr = s * ring
        draw.ellipse((c - rr, c - rr, c + rr, c + rr), outline=(40, 40, 48), width=max(1, s // 120))
    label = s * 0.11
    draw.ellipse((c - label, c - label, c + label, c + label), fill=ACCENT)
    hole = s * 0.02
    draw.ellipse((c - hole, c - hole, c + hole, c + hole), fill=WHITE)
    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    for path, size in TARGETS.items():
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        render(size).save(path, "PNG", optimize=True)
        print(f"wrote {path} ({size}px)")


if __name__ == "__main__":
    main()
```

Append to `mise.toml`:
```toml
[tasks."icons:generate"]
description = "Render app/addon icons"
run = "uv run tools/icons/generate.py"

[tasks.package]
description = "Build and zip the Kodi addon"
run = "npm run build && node scripts/package.mjs"
```

Run: `mise run icons:generate`
Expected: four `wrote …` lines. Open `public/icons/icon-512.png` and check that it shows a coral tile with a dark record.

- [ ] **Step 6: Add the manifest and the Apple meta tags**

`public/manifest.webmanifest`:
```json
{
  "name": "Musik",
  "short_name": "Musik",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "orientation": "any",
  "background_color": "#0f0f12",
  "theme_color": "#0f0f12",
  "icons": [
    { "src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

Replace the `<head>` of `index.html` with:
```html
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#0f0f12" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Musik" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <link rel="icon" type="image/png" href="/icons/icon-192.png" />
    <title>Musik</title>
  </head>
```

- [ ] **Step 7: Write the post-build and packaging scripts**

`scripts/write-addon-xml.mjs`:
```js
// Post-build: put addon.xml and the addon icon next to index.html in dist/.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { renderAddonXml } from './addon-xml.mjs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const template = readFileSync('addon/addon.xml.template', 'utf8');
writeFileSync('dist/addon.xml', renderAddonXml(template, version));
copyFileSync('addon/icon.png', 'dist/icon.png');
console.log(`dist/addon.xml written for version ${version}`);
```

`scripts/package.mjs`:
```js
// Zip dist/ into webinterface.musiccontrol-<version>.zip with the folder layout Kodi expects.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { zipSync } from 'fflate';

const ADDON_ID = 'webinterface.musiccontrol';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

/**
 * @param {string} dir
 * @param {Record<string, Uint8Array>} files
 */
function collect(dir, files) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) collect(path, files);
    else files[`${ADDON_ID}/${relative('dist', path).split(sep).join('/')}`] = readFileSync(path);
  }
  return files;
}

const files = collect('dist', {});
for (const required of ['addon.xml', 'index.html', 'icon.png']) {
  if (!files[`${ADDON_ID}/${required}`]) {
    throw new Error(`dist/${required} missing. Run "npm run build" first.`);
  }
}
const zipName = `${ADDON_ID}-${version}.zip`;
writeFileSync(zipName, zipSync(files, { level: 9 }));
console.log(`Wrote ${zipName} (${Object.keys(files).length} files)`);
```

Run: `npm install -D fflate`

In `package.json`, change the `build` script to:
```json
"build": "vite build && node scripts/write-addon-xml.mjs",
```

- [ ] **Step 8: Build, package and verify in dockerized Kodi**

Run: `mise run package && unzip -l webinterface.musiccontrol-0.1.0.zip`
Expected: the listing contains `webinterface.musiccontrol/addon.xml`, `webinterface.musiccontrol/index.html`, `webinterface.musiccontrol/icon.png`, `webinterface.musiccontrol/manifest.webmanifest`, `webinterface.musiccontrol/icons/…` and `webinterface.musiccontrol/assets/…`.

Run: `grep -o 'href="[^"]*manifest[^"]*"' dist/index.html`
Expected: `href="./manifest.webmanifest"`, a relative path rewritten by Vite.

Run: `docker compose --profile sample restart kodi-sample && mise run kodi:scan`
Expected: `Enabled addon webinterface.musiccontrol`.

Open http://localhost:8080/addons/webinterface.musiccontrol/ in a browser.
Expected: the app loads as served by Kodi itself, connects over WebSocket (Settings shows "WebSocket (live)"), and shows the album grid. If it doesn't, check `mise run kodi:logs` for addon load errors and compare `dist/addon.xml` with the format recorded in Task 3, Step 5.

- [ ] **Step 9: Write the deployment guide**

`docs/deploy.md`:
````markdown
# Deploying MusicControl to the LibreELEC Pi

## Build

```sh
mise run package    # → webinterface.musiccontrol-<version>.zip
```

## Install (first time)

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

## Update

Install the new zip the same way (Install from zip file). Kodi replaces the old version.
Then reload the home-screen app (close and reopen it).

## Verification on the Pi (do this for the first install and after Kodi updates)

| Check | Expected |
|---|---|
| Settings → Connection type | "WebSocket (live)" |
| Album grid scrolls on iPad | smooth, A–Z jumps correctly |
| Play an album from track 3 | starts at track 3 |
| Pause with the TV remote | Now Playing updates within 1 s |
| Volume −/+/mute in Now Playing | AVR volume changes via CEC |
| Background the app 5 min, reopen | reconnects and shows current track without reload |
| Settings → Update library | spinner until done; same when started from the TV |

**If volume does not reach the AVR:** change `DEFAULT_VOLUME_MODE` in
`src/lib/playback/volume-mode.ts` to `'action'`, rebuild, reinstall, and check again.

## Verification log

| Date | Version | Kodi | Result / notes |
|---|---|---|---|
````

- [ ] **Step 10: Run everything and commit**

Run: `npx vitest run && npm run check && npm run lint`
Expected: all green.

```bash
git add tools/icons public addon scripts docs/deploy.md index.html package.json package-lock.json mise.toml tsconfig.json tests/unit/scripts
git commit -m "feat(addon): home-screen manifest, icons, Kodi addon packaging and deploy guide" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 23: End-to-end tests (Playwright, WebKit, iPhone + iPad)

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/global-setup.ts`, `tests/e2e/playback.spec.ts`, `tests/e2e/library.spec.ts`, `tests/e2e/connection.spec.ts`
- Modify: `mise.toml` (tasks `test:e2e`, `test:e2e:docker`)

**Interfaces:**
- Consumes: the sample library (Task 2), dockerized Kodi (Task 3), `scripts/kodi-rpc.mjs`, and the accessible names from Tasks 16–21.

- [ ] **Step 1: Install Playwright with WebKit**

Run: `npm install -D @playwright/test && npx playwright install webkit`
Expected: WebKit downloads. On Arch, `npx playwright install-deps` is not supported. If launching WebKit later fails with missing libraries, use `mise run test:e2e:docker` (Step 6) instead.

- [ ] **Step 2: Write the config and global setup**

`playwright.config.ts`:
```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // One shared Kodi instance → strictly sequential.
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: 'http://localhost:4173',
    locale: 'de-DE',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 13'], locale: 'de-DE' } },
    { name: 'ipad', use: { ...devices['iPad (gen 7)'], locale: 'de-DE' } },
  ],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
```

`tests/e2e/global-setup.ts`:
```ts
import { rpc, waitForKodi } from '../../scripts/kodi-rpc.mjs';

export default async function globalSetup(): Promise<void> {
  try {
    await waitForKodi(15_000);
  } catch {
    throw new Error(
      'Dockerized Kodi is not running. Start it with: mise run sample:generate && mise run kodi:up sample && mise run kodi:scan',
    );
  }
  const { albums = [] } = (await rpc('AudioLibrary.GetAlbums', { properties: ['title'] })) as {
    albums?: { title: string }[];
  };
  if (!albums.some((album) => album.title === 'Zwei Seiten')) {
    throw new Error('Sample library not scanned. Run: mise run kodi:scan');
  }
  // Start every run from a stopped player.
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
}
```

- [ ] **Step 3: Write the playback and library specs**

`tests/e2e/playback.spec.ts`:
```ts
import { expect, test } from '@playwright/test';

test('play a track from a multi-disc album and control it in Now Playing', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('link', { name: /Zwei Seiten/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zwei Seiten' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CD 2' })).toBeVisible();

  await page.getByRole('button', { name: /Dritter Titel/ }).click();

  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toContainText('Dritter Titel');
  await expect(page.getByRole('button', { name: /Dritter Titel/ })).toHaveAttribute('aria-current', 'true');

  await mini.getByRole('button', { name: /Dritter Titel/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Dritter Titel' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Pause' }).click();
  await expect(sheet.getByRole('button', { name: 'Abspielen' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Nächster Titel' }).click();
  await expect(sheet.getByRole('heading', { name: 'Vierter Titel' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(sheet).toBeHidden();
});

test('album grid shows the sample library and the A–Z order', async ({ page }) => {
  await page.goto('/');
  const titles = page.locator('ul.grid li .title');
  await expect(titles.first()).toHaveText('20 Jahre Bravo Hits');
  await expect(page.getByRole('link', { name: /Ohne Cover/ })).toBeVisible();
});
```

`tests/e2e/library.spec.ts`:
```ts
import { expect, test } from '@playwright/test';

test('library scan from Settings shows progress until Kodi finishes', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByText('WebSocket (live)')).toBeVisible();

  // The sample library scans in well under a second, so the status may flash too briefly for a
  // plain toBeVisible(). Record whether it ever appeared instead of racing it.
  await page.evaluate(() => {
    const w = window as unknown as { __sawScan: boolean };
    w.__sawScan = false;
    new MutationObserver(() => {
      if (document.body.textContent?.includes('Wird aktualisiert')) w.__sawScan = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

  await page.getByRole('button', { name: 'Bibliothek aktualisieren' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __sawScan: boolean }).__sawScan))
    .toBe(true);
  await expect(page.getByText('Wird aktualisiert …')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Bibliothek aktualisieren' })).toBeEnabled();
});
```

`tests/e2e/connection.spec.ts`:
```ts
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const compose = (args: string) =>
  execSync(`docker compose --profile sample ${args}`, { stdio: 'inherit' });

test('shows the reconnect banner while Kodi is down and recovers', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'Restarting Kodi once is enough');
  test.setTimeout(180_000);

  await page.goto('/');
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();

  try {
    compose('stop kodi-sample');
    await expect(page.getByText('Verbindung zu Kodi wird hergestellt')).toBeVisible({ timeout: 20_000 });
  } finally {
    compose('start kodi-sample');
  }
  // While Kodi boots the app may pass through 'offline' (banner hidden, offline card shown),
  // so the real recovery signal is the album grid coming back.
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText('Verbindung zu Kodi wird hergestellt')).toBeHidden();
});
```

- [ ] **Step 4: Add the mise tasks**

Append to `mise.toml`:
```toml
[tasks."test:e2e"]
description = "Playwright E2E (WebKit iPhone + iPad) against dockerized Kodi (sample profile)"
run = "npx playwright test"

[tasks."test:e2e:docker"]
description = "Same as test:e2e, but WebKit runs in the official Playwright container (for hosts without WebKit deps)"
run = """
docker run --rm --network host -v "$PWD":/work -w /work \
  -v /var/run/docker.sock:/var/run/docker.sock \
  mcr.microsoft.com/playwright:v$(node -p "require('@playwright/test/package.json').version")-noble \
  sh -c 'apt-get update -qq && apt-get install -y -qq docker.io >/dev/null && npx playwright test'
"""
```

- [ ] **Step 5: Run the E2E suite**

Run: `mise run kodi:up sample && mise run kodi:scan && mise run test:e2e`
Expected: 7 passed, 1 skipped. That is 2 projects × (2 playback + 1 library + 1 connection), with the connection test skipped on iPad.

If a step is flaky because Kodi takes longer to report state, raise that `expect` timeout. Do **not** add fixed sleeps.

- [ ] **Step 6: Fallback when WebKit cannot launch on the host**

Run: `mise run test:e2e:docker`
Expected: the same result as Step 5.

- [ ] **Step 7: Commit**

```bash
git add playwright.config.ts tests/e2e mise.toml package.json package-lock.json
git commit -m "test(e2e): Playwright WebKit iPhone/iPad suite against dockerized Kodi" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 24: Verification on the real Pi

This task is manual and must be done with the user, because it needs physical access to the parents' setup or a remote session.

**Files:**
- Modify: `docs/deploy.md` (verification log), and possibly `src/lib/playback/volume-mode.ts`

- [ ] **Step 1: Run the full local suite one last time**

Run: `npx vitest run && npm run check && npm run lint && mise run test:e2e`
Expected: all green.

- [ ] **Step 2: Manual check with the personal library**

Run: `mise run kodi:down && mise run kodi:up personal && mise run kodi:scan && mise run dev`
Expected: your own `~/Music` albums appear with their covers. Note any mapping surprises, such as albums without titles or odd artists, as issues for sub-project 2, 4 or 5. Do not fix them here.

- [ ] **Step 3: Install on the Pi**

Follow `docs/deploy.md` "Install (first time)" with the zip from `mise run package`.

- [ ] **Step 4: Run the verification table**

Go through every row of the table in `docs/deploy.md`, "Verification on the Pi", on an iPhone **and** an iPad.

- [ ] **Step 5: Resolve the volume mode**

If volume −/+ does not change the AVR volume: set `DEFAULT_VOLUME_MODE = 'action'` in `src/lib/playback/volume-mode.ts`, run `npx vitest run tests/unit/playback`, repackage, reinstall and check again. Record which mode works.

- [ ] **Step 6: Record the results and commit**

Add a row to "Verification log" in `docs/deploy.md` with the date, version, Kodi version, the volume mode that works, and any failures.

```bash
git add docs/deploy.md src/lib/playback/volume-mode.ts
git commit -m "docs: record first verification on the LibreELEC Pi" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Spec coverage

| Spec section | Tasks |
|---|---|
| §2 Tech stack, relative base, hash router, ESLint layering rule | 1, 14 |
| §2 `kodi/rpc` (correlation, 8 s timeout, backoff, transports) | 4, 5, 6 |
| §2 `kodi/api` | 7 |
| §2 `library` seam, opaque IDs, domain types, sort keys | 9 |
| §2 `playback` (track lists, CEC volume fallback) | 10 |
| §2 `player` (notifications, local clock, resync) | 11 |
| §2 `library/maintenance` | 12 |
| §2 `artwork` | 8 |
| §2 `connection` (same-origin default, overrides, mode) | 6, 17 |
| §2 `i18n` (de default, en) | 13 |
| §3 App shell, mini-player, sheet, dark theme, safe areas | 15, 16, 17, 20 |
| §3 Home-screen web app (manifest, Apple meta, no SW) | 22 |
| §3 Albums grid, sort, A–Z | 18 |
| §3 Album detail, disc grouping, play/shuffle | 19 |
| §3 Now Playing incl. volume −/+/mute | 20 |
| §3 Settings incl. library scan/clean | 21 |
| §4 Data flow (WS → HTTP fallback, 30 s upgrade, 15 s resync, 2 s polling, visibility) | 6, 11, 17 |
| §5 Error handling (banner, offline card, typed errors, toasts, placeholders, empty state) | 4, 6, 15, 16, 17, 18 |
| §6 Docker Kodi, profiles, sample library, Vite proxy, mise tasks | 1, 2, 3, 9, 22, 23 |
| §6 Packaging & deployment, early real-device check | 22, 24 |
| §7 Testing strategy | every task, 23 |
| §9 Success criteria | 22 (1), 18/24 (2), 19/20/23 (3), 24 (4), 21/23 (5), 17/23/24 (6), 23 (7) |

**Deliberately deferred.** The spec lists `Playlist.OnClear/OnAdd/OnRemove` for the player store. Now Playing doesn't need them: the playing item comes from `Player.*` events plus resync. They belong to sub-project 3 (Queue), which also adds the queue view.
