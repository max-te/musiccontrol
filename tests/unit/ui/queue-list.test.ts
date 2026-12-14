import { describe, expect, it } from 'vite-plus/test';
import { dropIndex, moved } from '../../../src/ui/queue-list';

describe('dropIndex', () => {
  it('moves one slot per row height, rounding', () => {
    expect(dropIndex(2, 0, 56, 1, 6)).toBe(2);
    expect(dropIndex(2, 30, 56, 1, 6)).toBe(3);
    expect(dropIndex(2, 112, 56, 1, 6)).toBe(4);
    expect(dropIndex(2, -60, 56, 1, 6)).toBe(1);
  });

  it('clamps to the allowed range', () => {
    expect(dropIndex(2, -1000, 56, 1, 6)).toBe(1);
    expect(dropIndex(2, 1000, 56, 1, 6)).toBe(6);
  });

  it('stays put without a measurable row height', () => {
    expect(dropIndex(2, 500, 0, 1, 6)).toBe(2);
  });
});

describe('moved', () => {
  it('moves an item to its final index', () => {
    expect(moved(['a', 'b', 'c', 'd'], 1, 3)).toEqual(['a', 'c', 'd', 'b']);
    expect(moved(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(moved(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});
