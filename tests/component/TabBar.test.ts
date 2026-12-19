import Disc3 from '@lucide/svelte/icons/disc-3';
import Settings from '@lucide/svelte/icons/settings';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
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
