import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
import ConnectionBanner from '../../src/ui/ConnectionBanner.svelte';

describe('ConnectionBanner', () => {
  it.each(['connecting', 'reconnecting'] as const)('is shown while %s', (status) => {
    render(ConnectionBanner, { status });
    expect(screen.getByRole('status')).toHaveTextContent('Verbindung zu Kodi wird hergestellt');
  });

  it.each(['connected', 'offline'] as const)('is hidden when %s', (status) => {
    render(ConnectionBanner, { status });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
