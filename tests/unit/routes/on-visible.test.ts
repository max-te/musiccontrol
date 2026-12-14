import { describe, expect, it, vi } from 'vite-plus/test';
import { onVisible } from '../../../src/routes/on-visible';

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('onVisible', () => {
  it('calls back when the page becomes visible', () => {
    const callback = vi.fn();
    const stop = onVisible(window, callback);
    setVisibility('visible');
    expect(callback).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not call back when the page becomes hidden', () => {
    const callback = vi.fn();
    const stop = onVisible(window, callback);
    setVisibility('hidden');
    expect(callback).not.toHaveBeenCalled();
    stop();
  });

  it('does not call back after removal', () => {
    const callback = vi.fn();
    const stop = onVisible(window, callback);
    stop();
    setVisibility('visible');
    expect(callback).not.toHaveBeenCalled();
  });
});
