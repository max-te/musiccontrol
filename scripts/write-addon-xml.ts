// Post-build: put addon.xml, the addon icon and the Python helpers next to index.html in dist/.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { renderAddonXml } from './addon-xml.ts';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const template = readFileSync('addon/addon.xml.template', 'utf8');
writeFileSync('dist/addon.xml', renderAddonXml(template, version));
copyFileSync('addon/icon.png', 'dist/icon.png');
copyFileSync('addon/playlists.py', 'dist/playlists.py');
copyFileSync('addon/stall_guard.py', 'dist/stall_guard.py');
copyFileSync('addon/tags.py', 'dist/tags.py');
copyFileSync('addon/tag_parsers.py', 'dist/tag_parsers.py');
copyFileSync('addon/tag_scan.py', 'dist/tag_scan.py');
console.log(`dist/addon.xml written for version ${version}`);
