import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { renderAddonXml } from '../../../scripts/addon-xml.mjs';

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
