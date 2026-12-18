import { defineConfig } from 'oxfmt';

export default defineConfig({
  singleQuote: true,
  printWidth: 100,
  sortPackageJson: false,
  svelte: {},
  associations: [
    {
      files: ['*.svelte'],
      language: 'svelte',
    },
  ],
  ignorePatterns: [
    'dist/',
    'src/paraglide/',
    'tools/sample-library/out/',
    'tests/fixtures/',
    'docs/',
    'package-lock.json',
    'playwright-report/',
    'test-results/',
  ],
});
