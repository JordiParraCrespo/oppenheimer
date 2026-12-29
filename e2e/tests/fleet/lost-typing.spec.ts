import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession } from '../../support/sessions';
import { linkLive, signInAs } from '../../support/web';

/**
 * Keys typed as the terminal's connection drops reach the pane once: the ones
 * the drop swallowed on their way, and the ones typed until it is back. The
 * regression is a command that arrives with letters missing, or twice. The
 * browser's socket is cut under the console, whose terminal then redials.
 */
test.describe.configure({ timeout: 240_000 });
test.use({ baseURL: WEB_URL });

test('typing goes on over a connection that drops', async ({ page }) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleettyping');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'typing');
  const session = await createSession(api, box.id, installationId);

  // The connection as this test cuts it: `swallow` loses the keys on their
  // way, as a network that is gone does, and `cut` then ends the socket.
  let swallow = false;
  let cut = async () => {};
  let swallowed = 0;
  let screen = '';
  await page.routeWebSocket(/\/relay\/attach/, (browser) => {
    const relay = browser.connectToServer();
    let gone = false;
    browser.onMessage((message) => {
      if (gone) return;
      if (swallow && typeof message !== 'string') {
        swallowed += message.byteLength;
        return;
      }
      relay.send(message);
    });
    relay.onMessage((message) => {
      if (typeof message !== 'string') screen = (screen + message.toString()).slice(-100_000);
      browser.send(message);
    });
    cut = async () => {
      gone = true;
      swallow = false;
      await browser.close({ code: 4504, reason: 'cut by the test' });
      await relay.close();
    };
  });

  await signInAs(page, user);
  await page.goto(`/sessions/${session}`);
  await expect.poll(() => screen.includes('CLAUDE-SHIM argv='), { timeout: 120_000 }).toBe(true);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await toggle.getByRole('button', { name: 'Terminal' }).click();
  await page.locator('.xterm').first().click();

  for (const round of [1, 2, 3]) {
    const file = `typed-${round}`;
    await expect(linkLive(page)).toBeVisible();
    await page.keyboard.type(`printf x >> ~/${file}; ec`, { delay: 15 });
    swallow = true;
    await page.keyboard.type('ho ro', { delay: 15 });
    await cut();
    await page.keyboard.type(`und-$((${round}+40))-done`, { delay: 15 });
    await page.keyboard.press('Enter');
    await expect
      .poll(() => screen.includes(`round-${round + 40}-done`), { timeout: 30_000 })
      .toBe(true);
    expect(box.host.exec(`cat ~/${file}`)).toBe('x');
  }
  // A paste larger than one frame of the relay's, cut half way: the runner has
  // some of it, and the pane gets the rest, once. It then still attaches.
  const lines = Array.from({ length: 2_000 }, (_, i) => `${i}`.padStart(63, '.'));
  await expect(linkLive(page)).toBeVisible();
  await page.keyboard.type('cat > ~/pasted');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.evaluate(
    (text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      document
        .querySelector('.xterm-helper-textarea')
        ?.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
    },
    `${lines.join('\n')}\n`,
  );
  await cut();
  const pasted = () => box.host.exec('cat ~/pasted').trim().split('\n');
  await expect.poll(() => pasted().length, { timeout: 30_000 }).toBe(lines.length);
  expect(pasted()).toEqual(lines);

  expect(swallowed, 'nothing was lost on the way, so the test proved nothing').toBeGreaterThan(0);
});
