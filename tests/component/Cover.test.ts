import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
import Cover from '../../src/ui/Cover.svelte';

const placeholder = { initials: 'AR', hue: 200 };

describe('Cover', () => {
  it('shows the image when a src is given', () => {
    render(Cover, { src: '/image/x', placeholder, alt: 'Arrival' });
    const img = screen.getByRole('img', { name: 'Arrival' });
    expect(img).toHaveAttribute('src', '/image/x');
    expect(img).toHaveAttribute('loading', 'lazy');
  });

  it('cover images are not natively draggable', () => {
    render(Cover, { src: '/image/x', placeholder, alt: 'Arrival' });
    expect(screen.getByRole('img', { name: 'Arrival' })).toHaveAttribute('draggable', 'false');
  });

  it('shows initials without a src', () => {
    const { container } = render(Cover, { placeholder });
    expect(container).toHaveTextContent('AR');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('falls back to initials when the image fails to load', async () => {
    const { container } = render(Cover, { src: '/image/broken', placeholder, alt: 'x' });
    await fireEvent.error(screen.getByRole('img'));
    expect(container).toHaveTextContent('AR');
  });
});
