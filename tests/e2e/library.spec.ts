import { expect, test } from '@playwright/test';

test('library scan from Settings shows progress until Kodi finishes', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByText('WebSocket (live)')).toBeVisible();

  // The sample library scans in well under a second, so the status may flash too briefly for a
  // plain toBeVisible(). Record whether it ever appeared instead of racing it.
  await page.evaluate(() => {
    const w = window as unknown as { __sawScan: boolean };
    w.__sawScan = false;
    new MutationObserver(() => {
      if (document.body.textContent?.includes('Wird aktualisiert')) w.__sawScan = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

  await page.getByRole('button', { name: 'Bibliothek aktualisieren' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __sawScan: boolean }).__sawScan))
    .toBe(true);
  await expect(page.getByText('Wird aktualisiert …')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Bibliothek aktualisieren' })).toBeEnabled();
});
