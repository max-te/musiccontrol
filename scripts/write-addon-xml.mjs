// Post-build: put addon.xml and the addon icon next to index.html in dist/.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { renderAddonXml } from './addon-xml.mjs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const template = readFileSync('addon/addon.xml.template', 'utf8');
writeFileSync('dist/addon.xml', renderAddonXml(template, version));
copyFileSync('addon/icon.png', 'dist/icon.png');
console.log(`dist/addon.xml written for version ${version}`);
