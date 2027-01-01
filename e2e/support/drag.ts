import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Picks `handle` up from the keyboard, and answers once the drag takes the next
 * key. The drag layer drops an arrow or an Escape that comes too early: it needs
 * the item measured, which "over itself" announces, and it listens for keys from
 * a timer it sets at the pick-up, so one set here runs after it.
 */
export async function pickUp(page: Page, handle: Locator, name: string): Promise<void> {
  await handle.focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('status').filter({ hasText: `${name} is over ${name}.` }),
  ).toBeAttached();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
}
