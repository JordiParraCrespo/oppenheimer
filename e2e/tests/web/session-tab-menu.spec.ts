import { expect, test } from '@playwright/test';
import { connectInstallation, createSession, pairHost } from '../../support/sessions';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A right-click on a session's tab over Sessions opens the tab's closes and
 * the session's sidebar menu, and acts on that tab's session, not the page
 * on screen: muting it from the tab mutes it in the sidebar, and Delete asks
 * with the same dialog as its row. A menu that shut as it opened in a real
 * browser (its root swapped as it opened) passed the jsdom spec, so this one
 * right-clicks in Chromium.
 */
test("a session tab's menu offers its sidebar row's actions, for that session", async ({
  page,
}) => {
  test.slow();
  const owner = await provisionedUser('tab-menu');
  const hostId = await pairHost(owner.api, 'Tab menu box');
  const installationId = await connectInstallation(owner.api);
  const ids = [
    await createSession(owner.api, hostId, installationId),
    await createSession(owner.api, hostId, installationId),
  ];
  const name = (
    (await (await owner.api.get(`/api/v1/sessions/${ids[1]}`)).json()) as { name: string }
  ).name;

  await signInAs(page, owner.user);
  const strip = page.locator('[data-slot="chat-tab-strip"]');
  const tab = strip.locator('[data-slot="chat-tab"]').filter({ hasText: name });
  for (const id of ids) {
    await page.goto(`/sessions/${id}`);
    await expect(strip.locator('[data-slot="chat-tab"]').first()).toBeVisible();
  }
  // The page on screen is the first session; the menu is the second's.
  await page.goto(`/sessions/${ids[0]}`);
  await expect(tab).toBeVisible();
  // The bar is drawn again once the session answers, which shuts a menu opened before it.
  await page.waitForLoadState('networkidle');

  await tab.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Close tab', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Notifications & read' }).click();
  await page.getByRole('menuitem', { name: 'Mute notifications' }).click();
  const row = page.getByRole('link', { name: new RegExp(name) }).filter({
    has: page.getByRole('img', { name: 'Notifications muted' }),
  });
  await expect(row).toHaveCount(1);
  await expect
    .poll(async () => {
      const session = await (await owner.api.get(`/api/v1/sessions/${ids[1]}`)).json();
      return (session as { muted: boolean }).muted;
    })
    .toBe(true);
  await expect(page).toHaveURL(new RegExp(`/sessions/${ids[0]}$`));

  await tab.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('alertdialog')).toContainText(name);
});
