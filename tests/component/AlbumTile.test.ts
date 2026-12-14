import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
import AlbumTile from '../../src/ui/AlbumTile.svelte';

describe('AlbumTile', () => {
  it('is a link named by title and artist', () => {
    render(AlbumTile, {
      href: '#/album/k%3A8',
      title: 'Zwei Seiten',
      artist: 'Testband',
      placeholder: { initials: 'ZS', hue: 10 },
    });
    const link = screen.getByRole('link', { name: /Zwei Seiten/ });
    expect(link).toHaveAttribute('href', '#/album/k%3A8');
    expect(link).toHaveTextContent('Testband');
  });
});
