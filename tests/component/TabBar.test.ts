import { Disc3, Settings } from '@lucide/svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
import TabBar from '../../src/ui/TabBar.svelte';

describe('TabBar', () => {
  it('renders tab links and marks the active one', () => {
    render(TabBar, {
      tabs: [
        { href: '#/albums', label: 'Alben', icon: Disc3, active: true },
        { href: '#/settings', label: 'Einstellungen', icon: Settings, active: false },
      ],
    });
    const albums = screen.getByRole('link', { name: 'Alben' });
    expect(albums).toHaveAttribute('href', '#/albums');
    expect(albums).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Einstellungen' })).not.toHaveAttribute('aria-current');
  });
});
