import { beforeEach, describe, expect, it } from 'vitest';
import { QUEUE_PANEL_STORAGE_KEY, QueuePanelState } from '../../../src/ui/queue-panel.svelte';

const docked = () => new QueuePanelState(localStorage, () => true);
const drawer = () => new QueuePanelState(localStorage, () => false);

describe('QueuePanelState', () => {
  beforeEach(() => localStorage.clear());

  it('starts open when docked and closed as a drawer', () => {
    expect(docked().open).toBe(true);
    expect(drawer().open).toBe(false);
  });

  it('remembers that the docked panel was closed, until it is opened again', () => {
    docked().close();
    expect(docked().open).toBe(false);
    docked().toggle();
    expect(docked().open).toBe(true);
    expect(localStorage.getItem(QUEUE_PANEL_STORAGE_KEY)).toBeNull();
  });

  it('does not store the drawer', () => {
    const panel = drawer();
    panel.toggle();
    expect(panel.open).toBe(true);
    panel.close();
    expect(panel.open).toBe(false);
    expect(localStorage.getItem(QUEUE_PANEL_STORAGE_KEY)).toBeNull();
  });

  it('starts closed as a drawer after the window shrinks, and is docked again after it grows', () => {
    let isDocked = true;
    const panel = new QueuePanelState(localStorage, () => isDocked);
    isDocked = false;
    expect(panel.open).toBe(false);
    isDocked = true;
    expect(panel.open).toBe(true);
  });

  it('closes only the drawer when playback ends', () => {
    let isDocked = false;
    const panel = new QueuePanelState(localStorage, () => isDocked);
    panel.toggle();
    panel.closeDrawer();
    expect(panel.open).toBe(false);
    isDocked = true;
    panel.closeDrawer();
    expect(panel.open).toBe(true);
  });
});
