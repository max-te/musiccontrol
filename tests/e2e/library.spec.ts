import { expect, test } from './fixtures';

test('library scan from Settings shows progress until Kodi finishes', async ({ page, app }) => {
  await page.goto('/#/settings');
  await expect(app.settings.liveStatus).toBeVisible();

  // The sample library scans in well under a second, so the status may flash too briefly for a
  // plain toBeVisible(). Record whether it ever appeared instead of racing it.
  await page.evaluate(() => {
    const w = window as unknown as { __sawScan: boolean };
    w.__sawScan = false;
    new MutationObserver(() => {
      if (document.body.textContent?.includes('Wird aktualisiert')) w.__sawScan = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

  await app.settings.scanButton.click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __sawScan: boolean }).__sawScan))
    .toBe(true);
  await expect(app.settings.scanningStatus).toBeHidden({ timeout: 60_000 });
  await expect(app.settings.scanButton.locator).toBeEnabled();
});
