import { expect, test as base } from '@playwright/test';
import { createApp, type AppModel } from './models/app';

export const test = base.extend<{ app: AppModel }>({
  app: async ({ page }, use) => {
    await use(createApp(page));
  },
});

export { expect };
