import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
import GenreTile from '../../src/ui/GenreTile.svelte';

describe('GenreTile', () => {
  it('links to the genre and shows its name', () => {
    render(GenreTile, { href: '#/genre/k%3A2', name: 'Liedermacher', hue: 120 });
    expect(screen.getByRole('link', { name: 'Liedermacher' })).toHaveAttribute(
      'href',
      '#/genre/k%3A2',
    );
  });
});
