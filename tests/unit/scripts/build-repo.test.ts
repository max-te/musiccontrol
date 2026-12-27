import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAddonsXml,
  buildRepoSite,
  compareVersions,
  parseAddonXml,
  sha256Hex,
} from '../../../scripts/build-repo.mjs';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'musiccontrol-repo-'));
  tempDirs.push(dir);
  return dir;
}

function writeFakeAddonZip(dir: string, id: string, version: string, iconBytes?: Uint8Array) {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<addon id="${id}" version="${version}" name="MusicControl" provider-name="Max Teegen">
  <extension point="xbmc.webinterface"/>
  <extension point="xbmc.addon.metadata">
    <platform>all</platform>
    <assets>
      <icon>icon.png</icon>
    </assets>
  </extension>
</addon>
`;
  const files: Record<string, Uint8Array> = {
    [`${id}/addon.xml`]: strToU8(xml),
    [`${id}/index.html`]: strToU8(`<h1>${version}</h1>`),
  };
  if (iconBytes) {
    files[`${id}/icon.png`] = iconBytes;
  }
  const zipPath = join(dir, `${id}-${version}.zip`);
  writeFileSync(zipPath, zipSync(files));
  return zipPath;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('parseAddonXml', () => {
  it('parses repository/addon.xml with <dir> and sha256 hashes', () => {
    const xml = readFileSync('repository/addon.xml', 'utf8');
    const meta = parseAddonXml(xml);
    expect(meta.id).toBe('repository.musiccontrol');
    expect(meta.version).toBe('1.0.0');
    expect(meta.icon).toBe('icon.png');
    expect(meta.body).toContain('<dir>');
    expect(meta.body).toContain('https://max-te.github.io/musiccontrol/addons.xml');
    expect(meta.body).toContain('<hashes>sha256</hashes>');
    expect(meta.body).not.toContain('<?xml');
  });

  it('rejects non-semver versions and path traversal icons', () => {
    expect(() => parseAddonXml('<addon id="a.b" version="1.2"></addon>')).toThrow(/x\.y\.z/);
    expect(() =>
      parseAddonXml(
        '<addon id="a.b" version="1.2.3"><assets><icon>../bad.png</icon></assets></addon>',
      ),
    ).toThrow(/Invalid icon path/);
  });
});

describe('compareVersions', () => {
  it('compares numeric segments instead of strings', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '0.99.9')).toBeGreaterThan(0);
    expect(compareVersions('0.9.0', '0.9.0')).toBe(0);
  });
});

describe('buildAddonsXml', () => {
  it('sorts entries by id and strips individual XML declarations', () => {
    const first = parseAddonXml('<?xml version="1.0"?><addon id="z.addon" version="1.0.0"/>');
    const second = parseAddonXml('<?xml version="1.0"?><addon id="a.addon" version="2.0.0"/>');
    const xml = buildAddonsXml([first, second]);
    expect(
      xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<addons>'),
    ).toBe(true);
    expect(xml.indexOf('id="a.addon"')).toBeLessThan(xml.indexOf('id="z.addon"'));
    expect(xml.match(/<\?xml/g)).toHaveLength(1);
  });
});

describe('buildRepoSite', () => {
  it('keeps all release zips, indexes the latest version per id, and writes sha256 sidecars', () => {
    const root = makeTempDir();
    const zipsDir = join(root, 'zips');
    const outDir = join(root, 'out');
    mkdirSync(zipsDir);

    const oldIcon = new Uint8Array([1, 2, 3]);
    const newIcon = new Uint8Array([4, 5, 6]);
    writeFakeAddonZip(zipsDir, 'webinterface.musiccontrol', '0.9.0', oldIcon);
    writeFakeAddonZip(zipsDir, 'webinterface.musiccontrol', '0.10.0', newIcon);
    // An older repository zip in the releases directory should not override repository/addon.xml.
    writeFakeAddonZip(zipsDir, 'repository.musiccontrol', '0.1.0');

    const result = buildRepoSite({ outDir, zipsDir });

    expect(result.repoZipName).toBe('repository.musiccontrol-1.0.0.zip');
    expect(result.addons).toEqual([
      { id: 'repository.musiccontrol', version: '1.0.0', versions: ['1.0.0'] },
      { id: 'webinterface.musiccontrol', version: '0.10.0', versions: ['0.10.0', '0.9.0'] },
    ]);

    const addonsXml = readFileSync(join(outDir, 'addons.xml'), 'utf8');
    expect(addonsXml.match(/id="webinterface\.musiccontrol"/g)).toHaveLength(1);
    expect(addonsXml).toContain('id="webinterface.musiccontrol" version="0.10.0"');
    expect(addonsXml).toContain('id="repository.musiccontrol" version="1.0.0"');
    expect(readFileSync(join(outDir, 'addons.xml.sha256'), 'utf8')).toBe(
      `${sha256Hex(strToU8(addonsXml))}\n`,
    );

    // Both release zips remain downloadable with matching sha256 files.
    for (const version of ['0.9.0', '0.10.0']) {
      const zipPath = join(
        outDir,
        'webinterface.musiccontrol',
        `webinterface.musiccontrol-${version}.zip`,
      );
      const zipBytes = readFileSync(zipPath);
      expect(readFileSync(`${zipPath}.sha256`, 'utf8')).toBe(`${sha256Hex(zipBytes)}\n`);
    }
    expect(readFileSync(join(outDir, 'webinterface.musiccontrol', 'icon.png'))).toEqual(
      Buffer.from(newIcon),
    );

    // Top-level repo zip mirrors repository.musiccontrol/ and contains addon.xml + icon.png.
    const repoZip = readFileSync(join(outDir, 'repository.musiccontrol-1.0.0.zip'));
    const repoEntries = unzipSync(repoZip);
    const repoAddonXml = repoEntries['repository.musiccontrol/addon.xml'];
    if (!repoAddonXml) throw new Error('repository.musiccontrol/addon.xml missing from zip');
    expect(strFromU8(repoAddonXml)).toContain('version="1.0.0"');
    expect(repoEntries['repository.musiccontrol/icon.png']).toBeDefined();
    expect(
      readFileSync(
        join(outDir, 'repository.musiccontrol', 'repository.musiccontrol-1.0.0.zip.sha256'),
        'utf8',
      ),
    ).toBe(`${sha256Hex(repoZip)}\n`);
    expect(existsSync(join(outDir, 'repository.musiccontrol', 'icon.png'))).toBe(true);

    const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(indexHtml).toContain('href="repository.musiccontrol-1.0.0.zip"');
    expect(indexHtml).toContain('webinterface.musiccontrol-0.10.0.zip');
    expect(indexHtml).toContain('webinterface.musiccontrol-0.9.0.zip');
  });

  it('rejects a zip whose filename does not match its addon.xml id and version', () => {
    const root = makeTempDir();
    const zipsDir = join(root, 'zips');
    const outDir = join(root, 'out');
    mkdirSync(zipsDir);
    const badPath = writeFakeAddonZip(zipsDir, 'webinterface.musiccontrol', '0.9.0');
    writeFileSync(join(zipsDir, 'renamed.zip'), readFileSync(badPath));
    rmSync(badPath);

    expect(() => buildRepoSite({ outDir, zipsDir })).toThrow(/expected filename/);
  });
});
