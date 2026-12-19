import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync, createRawSnippet } from 'svelte';
import { describe, expect, it } from 'vitest';
import ResourceState from '../../src/ui/ResourceState.svelte';
import { FakeResource } from '../helpers/fake-resource.svelte';

const children = createRawSnippet<[string]>((value) => ({
  render: () => `<p>Inhalt: ${value()}</p>`,
}));

function renderState(resource: FakeResource<string>, extra: Record<string, unknown> = {}) {
  return render(ResourceState<string>, {
    resource,
    errorMessage: 'Das ging schief.',
    children,
    ...extra,
  });
}

describe('ResourceState', () => {
  it('says it is loading while there is no value and no error', () => {
    renderState(new FakeResource<string>());
    expect(screen.getByText('Wird geladen …')).toBeVisible();
  });

  it('shows the pending snippet instead of the default text', () => {
    const pending = createRawSnippet(() => ({ render: () => '<p>Warten</p>' }));
    renderState(new FakeResource<string>(), { pending });
    expect(screen.getByText('Warten')).toBeVisible();
    expect(screen.queryByText('Wird geladen …')).toBeNull();
  });

  it('shows the message and a retry button when there is an error and no value', async () => {
    const resource = new FakeResource<string>();
    resource.error = new Error('boom');
    renderState(resource);
    expect(screen.getByText('Das ging schief.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(resource.retries).toBe(1);
  });

  it('shows the value', () => {
    const resource = new FakeResource<string>();
    resource.value = 'Arrival';
    renderState(resource);
    expect(screen.getByText('Inhalt: Arrival')).toBeVisible();
    expect(screen.queryByText('Wird geladen …')).toBeNull();
  });

  it('keeps the value when an error is set', () => {
    const resource = new FakeResource<string>();
    resource.value = 'Arrival';
    resource.error = new Error('boom');
    renderState(resource);
    expect(screen.getByText('Inhalt: Arrival')).toBeVisible();
    expect(screen.queryByText('Das ging schief.')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the value while a read is running', () => {
    const resource = new FakeResource<string>();
    resource.value = 'Arrival';
    resource.loading = true;
    renderState(resource);
    expect(screen.getByText('Inhalt: Arrival')).toBeVisible();
    expect(screen.queryByText('Wird geladen …')).toBeNull();
  });

  it('follows the resource from loading to error to value', () => {
    const resource = new FakeResource<string>();
    renderState(resource);
    expect(screen.getByText('Wird geladen …')).toBeVisible();
    resource.error = new Error('boom');
    flushSync();
    expect(screen.getByText('Das ging schief.')).toBeVisible();
    resource.value = 'Arrival';
    flushSync();
    expect(screen.getByText('Inhalt: Arrival')).toBeVisible();
    expect(screen.queryByText('Das ging schief.')).toBeNull();
  });
});
