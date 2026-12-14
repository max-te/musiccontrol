import { describe, expect, it } from 'vite-plus/test';
import { artworkUrl, placeholderFor, toArtworkRef } from '../../../src/lib/artwork/artwork';

describe('artwork', () => {
  it('treats empty thumbnails as missing', () => {
    expect(toArtworkRef('')).toBeUndefined();
    expect(toArtworkRef(undefined)).toBeUndefined();
    expect(toArtworkRef(null)).toBeUndefined();
  });

  it('builds /image/ URLs with the encoded image:// reference', () => {
    const ref = toArtworkRef('image://music@%2fmusic%2fA%2f01.mp3/')!;
    expect(artworkUrl(ref, '')).toBe('/image/image%3A%2F%2Fmusic%40%252fmusic%252fA%252f01.mp3%2F');
    expect(artworkUrl(ref, 'http://pi:8080')).toMatch(/^http:\/\/pi:8080\/image\/image%3A/);
  });

  it('derives initials from the first two words', () => {
    expect(placeholderFor('Kuschelrock 5').initials).toBe('K5');
    expect(placeholderFor('Arrival').initials).toBe('AR');
    expect(placeholderFor('(What’s the Story) Morning Glory').initials).toBe('WT');
    expect(placeholderFor('über den wolken').initials).toBe('ÜD');
    expect(placeholderFor('   ').initials).toBe('?');
  });

  it('derives a stable hue in 0..359', () => {
    const a = placeholderFor('Ohne Cover');
    expect(a.hue).toBe(placeholderFor('Ohne Cover').hue);
    expect(a.hue).toBeGreaterThanOrEqual(0);
    expect(a.hue).toBeLessThan(360);
    expect(placeholderFor('Abbey Road').hue).not.toBe(a.hue);
  });
});
