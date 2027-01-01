// Zip dist/ into webinterface.musiccontrol-<version>.zip with the folder layout Kodi expects.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { zipSync } from 'fflate';

const ADDON_ID = 'webinterface.musiccontrol';
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

function collect(dir: string, files: Record<string, Uint8Array>): Record<string, Uint8Array> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) collect(path, files);
    else files[`${ADDON_ID}/${relative('dist', path).split(sep).join('/')}`] = readFileSync(path);
  }
  return files;
}

const files = collect('dist', {});
for (const required of [
  'addon.xml',
  'index.html',
  'icon.png',
  'playlists.py',
  'stall_guard.py',
  'tags.py',
  'tag_parsers.py',
  'tag_scan.py',
]) {
  if (!files[`${ADDON_ID}/${required}`]) {
    throw new Error(`dist/${required} missing. Run "pnpm run build" first.`);
  }
}
const zipName = `${ADDON_ID}-${version}.zip`;
writeFileSync(zipName, zipSync(files, { level: 9 }));
console.log(`Wrote ${zipName} (${Object.keys(files).length} files)`);
