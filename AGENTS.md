# MusicControl

MusicControl is a touch-friendly music web interface for Kodi 21, written in Svelte 5 and installed
as a Kodi webinterface addon. The README describes the development setup. The design specs are in
`docs/superpowers/specs/`.

## Toolchain

- mise pins Node 26, pnpm 12, uv and hk in `mise.toml`. mise also puts `node_modules/.bin` on the
  `PATH`, so `vite`, `vitest`, `oxlint` and `oxfmt` run the project's pinned versions.
- pnpm is the package manager.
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
- Python is used only for helper tests and tools. Run it through `uv run`, as the mise tasks do.

## Commands

mise tasks are the entry points. Several of them do more than the tool of the same name.

| Purpose                      | Command                   | Notes                                                                                             |
| ---------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------- |
| Format, lint, TypeScript     | `mise run lint`           | Oxfmt, Oxlint and type-aware lint. `mise run fix` applies fixes.                                  |
| Svelte type check            | `mise run check`          | Runs `svelte-check` and `tsrs -p tsconfig.node.json`. `mise run lint` does not type-check Svelte. |
| Tests                        | `mise run test`           | Runs Vitest and the pytest suite in `tests/addon`. `pnpm test` runs only Vitest.                  |
| Build                        | `mise run build`          | Runs `vite build` and then writes `dist/addon.xml`. `vite build` alone omits `addon.xml`.         |
| Dev server                   | `mise run dev`            | Proxies JSON-RPC to Kodi at `KODI_URL`. Start Kodi first (see below).                             |
| Dockerized Kodi              | `mise run kodi:up sample` | Then `mise run kodi:scan`. Stop it with `mise run kodi:down`.                                     |
| Mirror parity with live Kodi | `mise run test:parity`    | Needs dockerized Kodi with the sample library.                                                    |
| End-to-end (Playwright)      | `mise run test:e2e`       | Needs dockerized Kodi. On Arch Linux use `mise run test:e2e:docker`, because native WebKit fails. |

`mise tasks` lists the remaining tasks: packaging, deployment, fixture recording and icon
generation.

The pre-commit hook comes from `hk.pkl`. It runs Oxfmt and `oxlint --fix` on the staged files.
`mise install` registers the hook in the local git config. `hk check --all` runs the same steps on
every file. To skip the hook for one commit, set `HK=0`.

## Architecture rule

Code in `src/routes/` and `src/ui/` must not import `src/lib/kodi` directly. It goes through the
library, playback, player or connection modules instead. A lint rule in `oxlint.config.ts`
enforces this boundary.

## Review checklist

- [ ] Run `pnpm install` after pulling remote changes.
- [ ] Run `mise run lint`. Use `mise run fix` for format and lint fixes.
- [ ] Run `mise run check`.
- [ ] Run `mise run test`.
- [ ] If the change touches the Kodi API layer or the library mirror, run `mise run test:parity`
      against dockerized Kodi.
