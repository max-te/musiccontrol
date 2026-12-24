import { describe, expect, it } from 'vitest';
import { joinSections, type SheetAction } from '../../../src/ui/action-sheet';

const action = (label: string): SheetAction => ({ label, onselect: () => {} });

describe('joinSections', () => {
  it('puts a divider on the first action of every later section', () => {
    const joined = joinSections(
      [action('a'), action('b')],
      [action('c'), action('d')],
      [action('e')],
    );
    expect(joined.map((entry) => [entry.label, entry.divider ?? false])).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
      ['d', false],
      ['e', true],
    ]);
  });

  it('skips empty sections, so the first non-empty one gets no divider', () => {
    const joined = joinSections([], [action('a')], [], [action('b')]);
    expect(joined.map((entry) => [entry.label, entry.divider ?? false])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });

  it('leaves the given actions untouched', () => {
    const second = action('b');
    joinSections([action('a')], [second]);
    expect(second.divider).toBeUndefined();
  });
});
