import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listAddonPythonFiles, renderAddonXml } from '../../../scripts/addon-xml.ts';

const template = readFileSync('addon/addon.xml.template', 'utf8');

describe('renderAddonXml', () => {
  it('fills in the version', () => {
    const xml = renderAddonXml(template, '1.2.3');
    expect(xml).toContain('id="webinterface.musiccontrol"');
    expect(xml).toContain('version="1.2.3"');
    expect(xml).not.toContain('@VERSION@');
    expect(xml).toContain('point="xbmc.webinterface"');
    expect(xml).toContain('<import addon="xbmc.python" version="3.0.0"/>');
    expect(xml).toContain('<extension point="xbmc.python.script" library="playlists.py"/>');
    expect(xml.indexOf('point="xbmc.webinterface"')).toBeLessThan(
      xml.indexOf('point="xbmc.python.script"'),
    );
  });

  it('rejects non-semver versions (Kodi requires x.y.z)', () => {
    expect(() => renderAddonXml(template, '1.2')).toThrow(/version/);
  });
});

describe('listAddonPythonFiles', () => {
  it('returns sorted top-level .py files only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'musiccontrol-addon-'));
    try {
      writeFileSync(join(dir, 'tags.py'), '');
      writeFileSync(join(dir, 'playlists.py'), '');
      writeFileSync(join(dir, 'icon.png'), '');
      mkdirSync(join(dir, '__pycache__'));
      writeFileSync(join(dir, '__pycache__', 'tags.cpython-312.pyc'), '');
      mkdirSync(join(dir, 'nested.py'));
      writeFileSync(join(dir, 'nested.py', 'ignored.py'), '');

      expect(listAddonPythonFiles(dir)).toEqual(['playlists.py', 'tags.py']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
