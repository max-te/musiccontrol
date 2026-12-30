export function renderAddonXml(template: string, version: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Kodi addon version must be x.y.z, got "${version}"`);
  }
  return template.replaceAll('@VERSION@', version);
}
