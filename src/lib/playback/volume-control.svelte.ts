export const VOLUME_CONTROL_STORAGE_KEY = 'mc.volumeControl';

/** Slider sets an absolute level; buttons step up and down (needed when only CEC steps reach the AVR). */
export type VolumeControlStyle = 'slider' | 'buttons';

export class VolumeControl {
  style = $state<VolumeControlStyle>('slider');
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
    if (storage.getItem(VOLUME_CONTROL_STORAGE_KEY) === 'buttons') this.style = 'buttons';
  }

  setStyle(style: VolumeControlStyle): void {
    this.style = style;
    if (style === 'slider') this.#storage.removeItem(VOLUME_CONTROL_STORAGE_KEY);
    else this.#storage.setItem(VOLUME_CONTROL_STORAGE_KEY, style);
  }
}
