import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
import Library from '../../src/routes/Library.svelte';

describe('Library', () => {
  it('links to the three sections', () => {
    render(Library);
    expect(screen.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Alben' })).toHaveAttribute('href', '#/albums');
    expect(screen.getByRole('link', { name: 'Interpreten' })).toHaveAttribute('href', '#/artists');
    expect(screen.getByRole('link', { name: 'Playlisten' })).toHaveAttribute('href', '#/playlists');
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });
});
