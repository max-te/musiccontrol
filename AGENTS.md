# MusicControl

MusicControl is a touch-friendly music web interface for Kodi 21, written in Svelte 5 and installed
as a Kodi webinterface addon. The README describes the development setup. The design specs are in
`docs/superpowers/specs/`.

## Toolchain

- mise pins Node 26, pnpm 12 and uv in `mise.toml`. mise also puts `node_modules/.bin` on the
  `PATH`, so `vp` is the local vite-plus binary. There is no global `vp`, so commands that need it
  (`vp env …`, `vp toolchain --global`) do not work here.
- pnpm is the package manager. `vp install` calls pnpm, so `pnpm install` and `vp install` are
  equivalent.
- `pnpm-workspace.yaml` enforces a supply-chain policy. pnpm refuses package versions younger than
  three days and blocks dependency build scripts unless they are allowed. Do not weaken these
  settings to make an install pass.
- The `vite` dependency is an alias of `@voidzero-dev/vite-plus-core`. Import Vite APIs from
  `vite-plus`, because the lint rule `vite-plus/prefer-vite-plus-imports` rejects imports from
  `vite`.
- Python is used only for helper tests and tools. Run it through `uv run`, as the mise tasks do.

## Commands

mise tasks are the entry points. Several of them do more than the `vp` built-in of the same name.

| Purpose                      | Command                   | Notes                                                                                             |
| ---------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------- |
| Format, lint, TypeScript     | `vp check`                | Oxfmt, Oxlint and type-aware lint. `vp check --fix` applies fixes.                                |
| Svelte type check            | `mise run check`          | Runs `svelte-check` and `tsc -p tsconfig.node.json`. `vp check` does not check `.svelte`.         |
| Tests                        | `mise run test`           | Runs Vitest and the pytest suite in `tests/addon`. `vp test` runs only Vitest.                    |
| Build                        | `mise run build`          | Runs `vp build` and then writes `dist/addon.xml`. `vp build` alone omits `addon.xml`.             |
| Dev server                   | `mise run dev`            | Proxies JSON-RPC to Kodi at `KODI_URL`. Start Kodi first (see below).                             |
| Dockerized Kodi              | `mise run kodi:up sample` | Then `mise run kodi:scan`. Stop it with `mise run kodi:down`.                                     |
| Mirror parity with live Kodi | `mise run test:parity`    | Needs dockerized Kodi with the sample library.                                                    |
| End-to-end (Playwright)      | `mise run test:e2e`       | Needs dockerized Kodi. On Arch Linux use `mise run test:e2e:docker`, because native WebKit fails. |

`mise tasks` lists the remaining tasks: packaging, deployment, fixture recording and icon
generation.

`vp <name>` runs a Vite+ built-in, and `vp run <name>` runs the `package.json` script of that name.
In this project they differ: `vp check` runs Oxfmt and Oxlint, whereas `vp run check` runs
`svelte-check`. In the same way, `vp build` skips the `addon.xml` step that `vp run build` adds.

The pre-commit hook in `.vite-hooks/pre-commit` runs `vp staged`. That command runs
`vp check --fix` on the staged files.

## Architecture rule

Code in `src/routes/` and `src/ui/` must not import `src/lib/kodi` directly. It goes through the
library, playback, player or connection modules instead. A lint rule in `vite.config.ts` enforces
this boundary.

## Review checklist

- [ ] Run `pnpm install` after pulling remote changes.
- [ ] Run `vp check`. Use `vp check --fix` for format and lint fixes.
- [ ] Run `mise run check`.
- [ ] Run `mise run test`.
- [ ] If the change touches the Kodi API layer or the library mirror, run `mise run test:parity`
      against dockerized Kodi.

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `vp why <package>` to show the package-manager
dependency graph.

<!--VITE PLUS END-->
