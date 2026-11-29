import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const compose = (args: string) =>
  execSync(`docker compose --profile sample ${args}`, { stdio: 'inherit' });

test('shows the reconnect banner while Kodi is down and recovers', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'Restarting Kodi once is enough');
  test.setTimeout(180_000);

  await page.goto('/');
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();

  try {
    compose('stop kodi-sample');
    await expect(page.getByText('Verbindung zu Kodi wird hergestellt')).toBeVisible({
      timeout: 20_000,
    });
  } finally {
    compose('start kodi-sample');
  }
  // While Kodi boots the app may pass through 'offline' (banner hidden, offline card shown),
  // so the real recovery signal is the album grid coming back.
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText('Verbindung zu Kodi wird hergestellt')).toBeHidden();
});
