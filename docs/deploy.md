# Deploying MusicControl

## Build

```sh
pnpm run package    # → webinterface.musiccontrol-<version>.zip
```

## Install via Kodi add-on repository (recommended)

1. In Kodi: Settings → File manager → Add source → `https://max-te.github.io/musiccontrol/` (name it
   `MusicControl`).
2. Settings → Add-ons → Install from zip file → `MusicControl` → `repository.musiccontrol-1.0.0.zip`.
   (Alternatively, download `repository.musiccontrol-*.zip` from GitHub Releases and install it the
   same way.)
3. Settings → Add-ons → Install from repository → **MusicControl Repository** → Web interface →
   **MusicControl** → Install.
4. Continue at step 3 of the manual install below. Kodi checks for updates automatically after each
   new release.

## Install (first time, manual zip)

1. Copy the zip to the Kodi host (for example, on LibreELEC/CoreELEC via the Samba share
   `\\<host>\Downloads` or `scp webinterface.musiccontrol-*.zip root@<host>:/storage/downloads/`).
2. In Kodi: Settings → Add-ons → Install from zip file → Home folder → downloads → select the zip.
   (If asked, allow "Unknown sources" under Settings → System → Add-ons.)
3. Settings → Services → Control:
   - "Allow remote control via HTTP": on, port 8080 (set a username/password if wanted)
   - "Web interface": select **MusicControl**
   - "Allow remote control from applications on this system": on
   - "Allow remote control from applications on other systems": on (this enables WebSocket on port 9090)
4. On iPhone/iPad, open `http://<host>:8080/` in Safari → Share → "Add to Home Screen".
   Always open the app from that Home Screen icon: the add-on is served over plain HTTP, so Safari cannot
   mark the on-device library copy as persistent and may delete it after 7 days without use. Opened from
   the Home Screen, the copy is kept. If it is deleted anyway, the app only downloads the library again.

## Update

Install the new zip the same way (Install from zip file). Kodi replaces the old version.
Then reload the home-screen app (close and reopen it).

If an update changes `addon.xml`, restart Kodi after installing, because Kodi reads `addon.xml`
only at startup.

## Troubleshooting

**Volume does not reach an HDMI-CEC receiver (AVR):** open **Settings → Volume control** on the
client and switch from **Slider** to **Up and down buttons**. If the buttons still change only
Kodi's internal volume instead of the receiver, change `DEFAULT_VOLUME_MODE` in
`src/lib/playback/volume-mode.ts` to `'action'`, rebuild, reinstall, and check again.
