import { describe, expect, it } from 'vite-plus/test';
import { queueView } from '../../../src/routes/queue-view';

describe('queueView', () => {
  it('shows the error card only when there are no rows to keep', () => {
    expect(queueView('error', 0)).toBe('error');
    expect(queueView('error', 3)).toBe('list');
  });

  it('treats idle like loading until rows exist', () => {
    expect(queueView('idle', 0)).toBe('loading');
    expect(queueView('loading', 0)).toBe('loading');
    expect(queueView('loading', 2)).toBe('list');
    expect(queueView('idle', 2)).toBe('list');
  });

  it('lists once ready, even when empty', () => {
    expect(queueView('ready', 0)).toBe('list');
  });
});
