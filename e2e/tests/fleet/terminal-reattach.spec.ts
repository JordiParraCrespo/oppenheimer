import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession } from '../../support/sessions';
import { linkLive, signInAs } from '../../support/web';

/**
 * A terminal comes back by itself. When its tmux client dies on the host, or
 * the runner is killed under it, the session still runs: the regression is a
 * dead pane until the page is reloaded.
 */
test.describe.configure({ timeout: 240_000 });
test.use({ baseURL: WEB_URL });

test('a terminal whose client or runner died is attached again', async ({ page }) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetreattach');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'reattach');
  const session = await createSession(api, box.id, installationId);

  await signInAs(page, user);
  await page.goto(`/sessions/${session}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await toggle.getByRole('button', { name: 'Terminal' }).click({ timeout: 120_000 });
  await expect(linkLive(page)).toBeVisible({ timeout: 60_000 });

  const answers = async (file: string) => {
    await page.locator('.xterm').first().click();
    await page.keyboard.type(`printf x >> ~/${file}`, { delay: 15 });
    await page.keyboard.press('Enter');
    await expect
      .poll(() => box.host.exec(`cat ~/${file} 2>/dev/null || true`), { timeout: 45_000 })
      .toBe('x');
  };
  await answers('before');

  // Keys typed as a client or a runner dies are not the next one's to have:
  // each time, wait for that one, and for the pause that starts new typing.
  const attachedAgain = async (kill: () => void) => {
    const attached = page.waitForEvent('websocket', {
      predicate: (socket) => socket.url().includes('/relay/attach'),
      timeout: 45_000,
    });
    kill();
    await attached;
    await expect(linkLive(page)).toBeVisible({ timeout: 45_000 });
    // Longer than the pause: a key inside it is dropped, and so is what follows it.
    await page.waitForTimeout(2_500);
  };

  const clients = `tmux -L oppenheimer list-clients -t '=opp-${session}' -F '#{client_pid}'`;
  expect(box.host.exec(clients).trim()).not.toBe('');
  await attachedAgain(() => void box.host.exec(`${clients} | xargs kill -9`));
  await answers('client-died');

  // Typed right through it, a command runs whole or not at all.
  for (const run of [1, 2, 3]) {
    const typed = 'abcdefghijklmnopqrstuvwxyz0123456789';
    setTimeout(() => void box.host.exec(`${clients} | xargs -r kill -9`), 300);
    await page.keyboard.type(`printf %s ${typed} >> ~/through-${run}`, { delay: 25 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1_500);
    await expect(linkLive(page)).toBeVisible({ timeout: 45_000 });
    await page.keyboard.press('Control+C');
    expect(['', typed]).toContain(box.host.exec(`cat ~/through-${run} 2>/dev/null || true`));
    await answers(`after-${run}`);
  }

  await attachedAgain(() => box.host.killRunner());
  await answers('runner-died');
});
