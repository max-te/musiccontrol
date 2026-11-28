import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import App from '../../src/App.svelte';

describe('App scaffold', () => {
  it('renders the app name', () => {
    render(App);
    expect(screen.getByRole('heading', { name: 'MusicControl' })).toBeInTheDocument();
  });
});
