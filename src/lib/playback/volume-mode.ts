/**
 * How volume commands reach the AVR. Kodi forwards volume to the AVR via HDMI-CEC.
 * 'setvolume' uses Application.SetVolume/SetMute. If on the real Pi that only changes Kodi's
 * internal mixer, switch this to 'action' (Input.ExecuteAction volumeup/volumedown/mute,
 * which the CEC adapter intercepts). See docs/deploy.md, "Verification on the Pi".
 */
export type VolumeMode = 'setvolume' | 'action';

export const DEFAULT_VOLUME_MODE: VolumeMode = 'setvolume';
