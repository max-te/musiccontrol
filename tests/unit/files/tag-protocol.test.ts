import { describe, expect, it } from 'vitest';
import fixture from '../../fixtures/tag-protocol.json';
import type {
  KodiNotifications,
  TagProgress,
  TagReply,
  TagReport,
} from '../../../src/lib/kodi/api/types';

type TagNotification = KodiNotifications['Other.tags'];

const TAG_FIELD_KEYS = [
  'title',
  'artist',
  'albumArtist',
  'album',
  'track',
  'disc',
  'year',
  'genre',
] as const;

const REPORT_KEYS = [
  'file',
  'status',
  'container',
  'tagFormats',
  'tags',
  'presentKeys',
  'issues',
  'truncated',
  'hasArtwork',
] as const;

const TAG_ISSUES = [
  'missing_title',
  'missing_artist',
  'missing_album',
  'no_tags',
  'unsupported_format',
  'unreadable',
  'read_error',
  'excluded_from_scan',
  'nomedia',
  'not_in_library_path',
] as const;

function assertTagReportShape(report: unknown): asserts report is TagReport {
  expect(report).toBeTypeOf('object');
  expect(report).not.toBeNull();
  const obj = report as Record<string, unknown>;
  expect(Object.keys(obj).sort()).toEqual([...REPORT_KEYS].sort());

  expect(obj.file).toBeTypeOf('string');
  expect(['ok', 'unreadable', 'unsupported', 'error']).toContain(obj.status);
  expect(['mp3', 'flac', 'm4a', 'ogg', 'opus', 'wav', 'unknown']).toContain(obj.container);
  expect(Array.isArray(obj.tagFormats)).toBe(true);
  expect(Array.isArray(obj.presentKeys)).toBe(true);
  expect(Array.isArray(obj.issues)).toBe(true);
  for (const issue of obj.issues as unknown[]) {
    expect(TAG_ISSUES).toContain(issue);
  }
  expect(obj.truncated).toBeTypeOf('boolean');
  expect(obj.hasArtwork).toBeTypeOf('boolean');

  expect(obj.tags).toBeTypeOf('object');
  expect(obj.tags).not.toBeNull();
  const tags = obj.tags as Record<string, unknown>;
  expect(Object.keys(tags).sort()).toEqual([...TAG_FIELD_KEYS].sort());
  for (const key of TAG_FIELD_KEYS) {
    const val = tags[key];
    expect(val === null || typeof val === 'string').toBe(true);
  }
}

describe('Other.tags protocol fixture parity', () => {
  it('validates every fixture message against TagReply | TagProgress', () => {
    for (const testCase of fixture.cases) {
      for (const raw of testCase.messages) {
        const msg = raw as TagNotification;
        expect(msg.request).toBeTypeOf('string');
        expect(msg.ok).toBeTypeOf('boolean');

        if (!msg.ok) {
          const reply: TagReply = msg;
          expect(['invalid_request', 'failed']).toContain(reply.error);
          continue;
        }

        if ('partial' in msg && msg.partial) {
          const progress: TagProgress = msg;
          expect(progress.offset).toBeTypeOf('number');
          expect(Array.isArray(progress.results)).toBe(true);
          for (const report of progress.results) {
            assertTagReportShape(report);
          }
        } else if ('results' in msg) {
          const reply: TagReply = msg;
          expect(Array.isArray(reply.results)).toBe(true);
          for (const report of reply.results) {
            assertTagReportShape(report);
          }
        }
      }
    }
  });

  it('preserves %20 in percent_encoded_ok fixture case', () => {
    const encodedCase = fixture.cases.find(
      (c) => c.name === 'inspect_preserves_percent_encoded_uri',
    );
    expect(encodedCase).toBeDefined();
    expect(encodedCase!.openedFiles).toEqual(['http://server/Unsorted/Track%201.mp3']);

    const finalMsg = encodedCase!.messages.at(-1) as TagReply;
    expect(finalMsg.ok).toBe(true);
    if (finalMsg.ok) {
      expect(finalMsg.results).toHaveLength(1);
      const [report] = finalMsg.results;
      expect(report?.file).toBe('http://server/Unsorted/Track%201.mp3');
      expect(report?.file).toContain('%20');
    }
  });
});
