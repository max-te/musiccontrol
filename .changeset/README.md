# Changesets

This folder holds pending release notes and version-bump intents managed by
[`@changesets/cli`](https://changesets.dev).

## Workflow

1. Record a user-facing change:

   ```sh
   pnpm run changeset
   ```

2. Prepare a release (bumps `package.json` and updates `CHANGELOG.md`, formatted with Oxfmt):

   ```sh
   pnpm run release:version
   ```

   Commit the changes, then create the `v<version>` tag:

   ```sh
   pnpm run release:tag
   ```

3. Push the commit and tag (`git push --follow-tags`). `.github/workflows/release.yml` builds the
   add-on, publishes the GitHub Release with the matching `CHANGELOG.md` section, and updates the
   Kodi add-on repository on GitHub Pages.
