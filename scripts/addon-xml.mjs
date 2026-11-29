/**
 * @param {string} template
 * @param {string} version
 * @returns {string}
 */
export function renderAddonXml(template, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Kodi addon version must be x.y.z, got "${version}"`);
  }
  return template.replaceAll('@VERSION@', version);
}
