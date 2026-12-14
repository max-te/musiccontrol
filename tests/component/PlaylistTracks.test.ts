import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import PlaylistTracks from '../../src/ui/PlaylistTracks.svelte';
import type { PlaylistRow } from '../../src/ui/playlist-tracks';

const rows: PlaylistRow[] = [
  { key: 'a', title: 'Eins', artist: 'A', duration: 65, available: true },
  { key: 'b', title: 'Zwei', artist: 'B', duration: 120, available: false },
  { key: 'c', title: 'Drei', artist: 'C', duration: 30, available: true },
];

function setup() {
  const onplay = vi.fn();
  const onmore = vi.fn();
  const onmove = vi.fn();
  const result = render(PlaylistTracks, { rows, onplay, onmore, onmove });
  return { ...result, onplay, onmore, onmove };
}

afterEach(() => vi.restoreAllMocks());

describe('PlaylistTracks', () => {
  it('plays a row by position', async () => {
    const { onplay } = setup();
    await fireEvent.click(screen.getByRole('button', { name: /Drei/ }));
    expect(onplay).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('shows title, artist and duration', () => {
    setup();
    const button = screen.getByRole('button', { name: /Eins/ });
    expect(button).toHaveTextContent('A');
    expect(button).toHaveTextContent('1:05');
  });

  it('unavailable rows cannot be played but keep ⋯ and the handle', () => {
    const { container } = setup();
    const item = screen.getAllByRole('listitem')[1]!;
    expect(within(item).getByRole('button', { name: /Zwei/ })).toBeDisabled();
    expect(within(item).getByRole('button', { name: 'Weitere Aktionen' })).toBeEnabled();
    expect(item.querySelector('[data-no-sheet-drag]')).not.toBeNull();
    expect(container.querySelectorAll('[data-no-sheet-drag]')).toHaveLength(3);
  });

  it('⋯ reports the position and is described by the title', async () => {
    const { onmore } = setup();
    const more = screen.getAllByRole('button', { name: 'Weitere Aktionen' })[1]!;
    expect(more).toHaveAccessibleDescription('Zwei');
    await fireEvent.click(more);
    expect(onmore).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('marks the playing row', () => {
    render(PlaylistTracks, {
      rows,
      playingKey: 'c',
      onplay: vi.fn(),
      onmore: vi.fn(),
      onmove: vi.fn(),
    });
    expect(screen.getByRole('button', { name: /Drei/ })).toHaveAttribute('aria-current', 'true');
  });

  it('drags a row by its handle', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { container, onmove } = setup();
    const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 160, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 212, pointerId: 3 });
    await fireEvent.pointerUp(handle, { clientY: 212, pointerId: 3 });
    expect(onmove).toHaveBeenCalledExactlyOnceWith(0, 2);
  });

  it('describes ⋯ by the title even when the row key contains spaces and slashes', () => {
    render(PlaylistTracks, {
      rows: [
        {
          key: '/music/Abbey Road/01 Come Together.mp3#0',
          title: 'Come Together',
          artist: 'The Beatles',
          duration: 259,
          available: true,
        },
        {
          key: '/music/Abbey Road/02 Something.mp3#0',
          title: 'Something',
          artist: 'The Beatles',
          duration: 183,
          available: true,
        },
      ],
      onplay: vi.fn(),
      onmore: vi.fn(),
      onmove: vi.fn(),
    });
    const more = screen.getAllByRole('button', { name: 'Weitere Aktionen' });
    expect(more[0]).toHaveAccessibleDescription('Come Together');
    expect(more[1]).toHaveAccessibleDescription('Something');
  });
});
