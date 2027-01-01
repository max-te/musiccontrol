import { readdirSync } from 'node:fs';

export function renderAddonXml(template: string, version: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Kodi addon version must be x.y.z, got "${version}"`);
  }
  return template.replaceAll('@VERSION@', version);
}

export function listAddonPythonFiles(dir = 'addon'): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.py'))
    .map((entry) => entry.name)
    .sort();
}
