import { describe, expect, it } from 'vitest';
import { extractChangelogNotes } from '../../../scripts/changelog-notes.mjs';

const sample = `# Changelog

## 1.2.0

### Minor Changes

- abc1234: Add folder browsing.

## 1.1.0

### Patch Changes

- def5678: Fix mini-player cover size.
`;

describe('extractChangelogNotes', () => {
  it('returns the body for the requested version and stops at the next version heading', () => {
    expect(extractChangelogNotes(sample, '1.2.0')).toBe(
      '### Minor Changes\n\n- abc1234: Add folder browsing.',
    );
  });

  it('returns the last version section cleanly', () => {
    expect(extractChangelogNotes(sample, '1.1.0')).toBe(
      '### Patch Changes\n\n- def5678: Fix mini-player cover size.',
    );
  });

  it('matches the exact version heading', () => {
    expect(extractChangelogNotes(sample, '1.2')).toBeNull();
    expect(extractChangelogNotes(sample, '1.2.0-rc.1')).toBeNull();
  });

  it('returns null for an empty section or missing version', () => {
    expect(extractChangelogNotes('# Changelog\n\n## 1.0.0\n\n## 0.9.0\n\n- Init\n', '1.0.0')).toBe(
      null,
    );
    expect(extractChangelogNotes(sample, '2.0.0')).toBeNull();
  });

  it('handles CRLF line endings', () => {
    expect(extractChangelogNotes(sample.replaceAll('\n', '\r\n'), '1.2.0')).toBe(
      '### Minor Changes\n\n- abc1234: Add folder browsing.',
    );
  });
});
