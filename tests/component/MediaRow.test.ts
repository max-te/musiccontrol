import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import MediaRow from '../../src/ui/MediaRow.svelte';

const placeholder = { initials: 'AB', hue: 10 };

describe('MediaRow', () => {
  it('renders a link with title and subtitle when given an href', () => {
    render(MediaRow, { href: '#/artist/k%3A5', title: 'ABBA', subtitle: 'Pop', placeholder });
    const link = screen.getByRole('link', { name: /ABBA/ });
    expect(link).toHaveAttribute('href', '#/artist/k%3A5');
    expect(link).toHaveTextContent('Pop');
  });

  it('renders a button that calls onclick otherwise', async () => {
    const onclick = vi.fn();
    render(MediaRow, { title: 'Fernando', subtitle: 'Kuschelrock 5', placeholder, onclick });
    await fireEvent.click(screen.getByRole('button', { name: /Fernando/ }));
    expect(onclick).toHaveBeenCalledOnce();
  });

  it('marks the playing song and respects disabled', () => {
    render(MediaRow, { title: 'X', placeholder, onclick: vi.fn(), playing: true, disabled: true });
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-current', 'true');
    expect(button).toBeDisabled();
  });
});
