import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import AlphabetScrubber from '../../src/ui/AlphabetScrubber.svelte';

const letters = ['#', 'A', 'B', 'D', 'Z'];

function setup() {
  const onselect = vi.fn();
  const { container } = render(AlphabetScrubber, { letters, onselect });
  const strip = container.querySelector('.scrubber') as HTMLElement;
  // 5 letters over 100 px → 20 px each
  strip.getBoundingClientRect = () =>
    ({ top: 0, height: 100, left: 0, width: 24, bottom: 100, right: 24, x: 0, y: 0 }) as DOMRect;
  return { onselect, strip, container };
}

describe('AlphabetScrubber', () => {
  it('selects the letter under the finger and follows the drag', async () => {
    const { onselect, strip, container } = setup();
    await fireEvent.pointerDown(strip, { clientY: 25 });
    await fireEvent.pointerMove(strip, { clientY: 30 });
    await fireEvent.pointerMove(strip, { clientY: 95 });
    expect(onselect.mock.calls.map((c) => c[0])).toEqual(['A', 'Z']);
    expect(container.querySelector('.bubble')).toHaveTextContent('Z');
    await fireEvent.pointerUp(strip);
    expect(container.querySelector('.bubble')).toBeNull();
  });

  it('clamps outside the strip', async () => {
    const { onselect, strip } = setup();
    await fireEvent.pointerDown(strip, { clientY: -50 });
    await fireEvent.pointerMove(strip, { clientY: 500 });
    expect(onselect.mock.calls.map((c) => c[0])).toEqual(['#', 'Z']);
  });

  it('ignores moves without a press', async () => {
    const { onselect, strip } = setup();
    await fireEvent.pointerMove(strip, { clientY: 50 });
    expect(onselect).not.toHaveBeenCalled();
  });
});
