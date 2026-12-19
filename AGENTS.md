# MusicControl

MusicControl is a touch-friendly music web interface for Kodi 21, written in Svelte 5 and installed
as a Kodi webinterface addon. The README describes the development setup. The design specs are in
`docs/superpowers/specs/`.

## Toolchain

- pnpm is the package manager and task runner. `package.json` pins pnpm (`packageManager`), Node 26
  (`devEngines.runtime`), and `uv` and `prek` (`aqua:` tools). Running commands through `pnpm run`
  or `pnpm exec` puts `node_modules/.bin` on `PATH` so tools use the project's pinned versions.
- `pnpm-workspace.yaml` enforces a supply-chain policy. pnpm refuses package versions younger than
  three days and blocks dependency build scripts unless they are allowed. Do not weaken these
  settings to make an install pass.
- `package.json` pins Vite, Vitest, Oxlint, Oxfmt and `tsrs` to exact versions.
  `oxlint.config.ts` and `oxfmt.config.ts` configure the linter and the formatter. Oxlint runs
  type-aware rules and type checking through `tsrs-lint`, which `tsrs` provides.
- There is no `typescript` package. `package.json` installs `tsrs`, the Rust port of TypeScript 7.1,
  under the alias `typescript` (`npm:tsrs@…`), so `svelte-check`, `oxlint` and the check script
  share one compiler. The compiler command is `tsrs`. There is no `tsc`.
- `tsconfig.json` registers the content mapper `@sveltejs/ts-content-mapper`, which turns
  `.svelte` files into TypeScript. `svelte-check` and the type-aware lint use it. `tsrs-lint` needs
  `TSRS_LINT_RUN_EXTERNAL_CODE`, which `oxlint.config.ts` sets. To run `tsrs` on `tsconfig.json`
  directly, pass `--runExternalCode`.
- Python is used only for helper tests and tools. Run it through `pnpm exec uv run`, as the
  `package.json` scripts do.

## Commands

`package.json` scripts are the entry points. Several of them do more than the tool of the same name.

| Purpose                      | Command                   | Notes                                                                                              |
| ---------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------- |
| Format, lint, TypeScript     | `pnpm run lint`           | Oxfmt, Oxlint and type-aware lint. `pnpm run fix` applies fixes.                                   |
| Svelte type check            | `pnpm run check`          | Runs `svelte-check` and `tsrs -p tsconfig.node.json`. `pnpm run lint` does not type-check Svelte.  |
| Tests                        | `pnpm test`               | Runs Vitest and the pytest suite in `tests/addon`. `pnpm run test:unit` runs only Vitest.          |
| Build                        | `pnpm run build`          | Runs `vite build` and then writes `dist/addon.xml`. `vite build` alone omits `addon.xml`.          |
| Cached full check            | `pnpm pipeline`           | Runs `build`, `lint`, `check`, `test:unit`, and `test:addon` with caching. Pass `--full` if clean. |
| Dev server                   | `pnpm run dev`            | Proxies JSON-RPC to Kodi at `KODI_URL`. Start Kodi first (see below).                              |
| Dockerized Kodi              | `pnpm run kodi:up sample` | Then `pnpm run kodi:scan`. Stop it with `pnpm run kodi:down`.                                      |
| Mirror parity with live Kodi | `pnpm run test:parity`    | Needs dockerized Kodi with the sample library.                                                     |
| End-to-end (Playwright)      | `pnpm run test:e2e`       | Needs dockerized Kodi. On Arch Linux use `pnpm run test:e2e:docker`, because native WebKit fails.  |

`pnpm run` lists the remaining scripts: packaging, deployment, fixture recording and icon
generation. `pnpm-workspace.yaml` defines `tasks`, `pipelines` (`default` and `release`), and
`concurrencyGroups` (`paraglide` and `kodi`). Run `pnpm tasks status` to inspect running or waiting
tasks in those groups.

The pre-commit hook comes from `prek.toml`. It runs `oxlint --fix` and Oxfmt on staged files and
re-stages the fixes. `pnpm install` registers the hook in the local git config via `prepare`.
`pnpm exec prek run --all-files` runs the same steps on every file. To skip a hook for one commit,
set `PREK_SKIP=<id>` (or pass `git commit --no-verify` to skip all hooks).

## Architecture rule

Code in `src/routes/` and `src/ui/` must not import `src/lib/kodi` directly. It goes through the
library, playback, player or connection modules instead. A lint rule in `oxlint.config.ts`
enforces this boundary.

## Review checklist

- [ ] Run `pnpm install` after pulling remote changes.
- [ ] Run `pnpm run lint`. Use `pnpm run fix` for format and lint fixes.
- [ ] Run `pnpm run check`.
- [ ] Run `pnpm test`.
- [ ] If the change touches the Kodi API layer or the library mirror, run `pnpm run test:parity`
      against dockerized Kodi.
