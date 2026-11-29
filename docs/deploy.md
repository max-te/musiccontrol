# Deploying MusicControl to the LibreELEC Pi

## Build

```sh
mise run package    # → webinterface.musiccontrol-<version>.zip
```

## Install (first time)

1. Copy the zip to the Pi, for example via the Samba share `\\<pi>\Downloads`, or
   `scp webinterface.musiccontrol-*.zip root@<pi>:/storage/downloads/`.
2. On the TV: Settings → Add-ons → Install from zip file → Home folder → downloads → select the zip.
   (If asked, allow "Unknown sources" under Settings → System → Add-ons.)
3. Settings → Services → Control:
   - "Allow remote control via HTTP": on, port 8080 (set a username/password if wanted)
   - "Web interface": select **MusicControl**
   - "Allow remote control from applications on this system": on
   - "Allow remote control from applications on other systems": on (this enables WebSocket on port 9090)
4. On the iPhone/iPad, open `http://<pi>:8080/` in Safari → Share → "Add to Home Screen".

## Update

Install the new zip the same way (Install from zip file). Kodi replaces the old version.
Then reload the home-screen app (close and reopen it).

## Verification on the Pi (do this for the first install and after Kodi updates)

| Check                              | Expected                                          |
| ---------------------------------- | ------------------------------------------------- |
| Settings → Connection type         | "WebSocket (live)"                                |
| Album grid scrolls on iPad         | smooth, A–Z jumps correctly                       |
| Play an album from track 3         | starts at track 3                                 |
| Pause with the TV remote           | Now Playing updates within 1 s                    |
| Volume −/+/mute in Now Playing     | AVR volume changes via CEC                        |
| Background the app 5 min, reopen   | reconnects and shows current track without reload |
| Settings → Update library          | spinner until done; same when started from the TV |

**If volume does not reach the AVR:** change `DEFAULT_VOLUME_MODE` in
`src/lib/playback/volume-mode.ts` to `'action'`, rebuild, reinstall, and check again.

## Verification log

| Date | Version | Kodi | Result / notes |
| ---- | ------- | ---- | -------------- |
