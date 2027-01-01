// Post-build: put addon.xml, the addon icon and the Python helpers next to index.html in dist/.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listAddonPythonFiles, renderAddonXml } from './addon-xml.ts';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const template = readFileSync('addon/addon.xml.template', 'utf8');
writeFileSync('dist/addon.xml', renderAddonXml(template, version));
copyFileSync('addon/icon.png', 'dist/icon.png');
for (const name of listAddonPythonFiles()) {
  copyFileSync(join('addon', name), join('dist', name));
}
console.log(`dist/addon.xml written for version ${version}`);
