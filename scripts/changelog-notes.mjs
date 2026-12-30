// Extract the release notes body for one version heading from CHANGELOG.md.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Return the trimmed markdown body under `## <version>`, or null when absent or empty.
 * @param {string} markdown
 * @param {string} version
 * @returns {string | null}
 */
export function extractChangelogNotes(markdown, version) {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  const heading = `## ${version}`;
  const startIndex = lines.findIndex((line) => line.trim() === heading);
  if (startIndex === -1) return null;

  const rest = lines.slice(startIndex + 1);
  const endOffset = rest.findIndex((line) => /^##\s+/.test(line));
  const bodyLines = endOffset === -1 ? rest : rest.slice(0, endOffset);
  const body = bodyLines.join('\n').trim();
  return body.length > 0 ? body : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const version = process.argv[2];
  const filePath = process.argv[3] ?? 'CHANGELOG.md';
  if (!version) {
    throw new Error('Usage: node scripts/changelog-notes.mjs <version> [changelog-path]');
  }
  if (!existsSync(filePath)) process.exit(1);
  const notes = extractChangelogNotes(readFileSync(filePath, 'utf8'), version);
  if (!notes) process.exit(1);
  process.stdout.write(`${notes}\n`);
}
