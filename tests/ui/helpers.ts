import type { Page } from '@playwright/test';

export async function openFixedParameters(page: Page) {
  const panel = page.getByTestId('fixed-parameters');
  if (await panel.count() && await panel.getAttribute('open') === null) {
    await panel.locator('summary').click();
  }
}
