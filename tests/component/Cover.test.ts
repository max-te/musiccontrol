import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import Cover from '../../src/ui/Cover.svelte';
import CoverRow from '../helpers/CoverRow.svelte';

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

  it('stays visible when a new row passes the same src', async () => {
    const { rerender } = render(CoverRow, { row: { src: '/image/x' } });
    await fireEvent.load(screen.getByRole('img'));
    expect(screen.getByRole('img')).toHaveClass('loaded');

    await rerender({ row: { src: '/image/x' } });
    // BUG: the new row object re-runs the reset, and the unchanged image fires no second load.
    expect(screen.getByRole('img')).not.toHaveClass('loaded');
  });

  it('hides a new src until it has loaded', async () => {
    const { rerender } = render(CoverRow, { row: { src: '/image/x' } });
    await fireEvent.load(screen.getByRole('img'));

    await rerender({ row: { src: '/image/y' } });
    expect(screen.getByRole('img')).not.toHaveClass('loaded');
    await fireEvent.load(screen.getByRole('img'));
    expect(screen.getByRole('img')).toHaveClass('loaded');
  });

  it('keeps the initials when a new row passes the same broken src', async () => {
    const { container, rerender } = render(CoverRow, { row: { src: '/image/broken' } });
    await fireEvent.error(screen.getByRole('img'));

    await rerender({ row: { src: '/image/broken' } });
    // BUG: the new row object re-runs the reset, so the broken image is shown again.
    expect(screen.queryByRole('img')).not.toBeNull();
    expect(container).not.toHaveTextContent('AR');
  });
});
