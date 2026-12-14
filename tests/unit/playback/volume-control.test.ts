import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  VOLUME_CONTROL_STORAGE_KEY,
  VolumeControl,
} from '../../../src/lib/playback/volume-control.svelte';

describe('VolumeControl', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to the slider', () => {
    expect(new VolumeControl(localStorage).style).toBe('slider');
  });

  it('persists the buttons style', () => {
    new VolumeControl(localStorage).setStyle('buttons');
    expect(new VolumeControl(localStorage).style).toBe('buttons');
  });

  it('forgets the choice when switching back to the slider', () => {
    const control = new VolumeControl(localStorage);
    control.setStyle('buttons');
    control.setStyle('slider');
    expect(localStorage.getItem(VOLUME_CONTROL_STORAGE_KEY)).toBeNull();
  });
});
