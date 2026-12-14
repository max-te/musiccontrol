import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const compose = (args: string) =>
  execSync(`docker compose --profile sample ${args}`, { stdio: 'inherit' });

test('shows the reconnect banner while Kodi is down and recovers', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'Restarting Kodi once is enough');
  test.setTimeout(180_000);

  await page.goto('/#/albums');
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();

  const banner = page.getByText('Verbindung zu Kodi wird hergestellt');
  try {
    compose('stop kodi-sample');
    await expect(banner).toBeVisible({ timeout: 20_000 });
  } catch (error) {
    try {
      compose('start kodi-sample');
    } catch (startError) {
      console.error('Failed to restart kodi-sample after a failed outage check:', startError);
    }
    throw error;
  }
  compose('start kodi-sample');

  // The album grid stays rendered while reconnecting, so the banner disappearing is the real
  // recovery signal. Kodi needs a while to boot.
  await expect(banner).toBeHidden({ timeout: 120_000 });
  // The banner is also hidden in the 'offline' state, so confirm the live WebSocket is back
  // (hash navigation keeps the page, and thus its connection, alive).
  await page.goto('/#/settings');
  await expect(page.getByText('WebSocket (live)')).toBeVisible({ timeout: 120_000 });
});
