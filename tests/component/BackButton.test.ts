import { fireEvent, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import BackButton from '../../src/routes/BackButton.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function setup(historyLength: number) {
  vi.spyOn(history, 'length', 'get').mockReturnValue(historyLength);
  const back = vi.spyOn(history, 'back').mockImplementation(() => {});
  const stub = stubServices();
  renderWithServices(stub.services, BackButton, { fallback: { name: 'library' } });
  return { stub, back };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BackButton', () => {
  it('navigates to the fallback when there is no history', async () => {
    const { stub, back } = setup(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({ name: 'library' });
    expect(back).not.toHaveBeenCalled();
  });

  it('goes back when there is history', async () => {
    const { stub, back } = setup(2);
    await fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(back).toHaveBeenCalledOnce();
    expect(stub.router.navigate).not.toHaveBeenCalled();
  });
});
