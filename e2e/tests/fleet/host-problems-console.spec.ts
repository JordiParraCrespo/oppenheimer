import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';
import { signInAs } from '../../support/web';

/**
 * What a real runner finds wrong with its host, on the host's card. A fleet
 * host has no service, which is a problem of its own, so it starts with one;
 * a crash kept on its disk adds another. Needs the console on `WEB_URL`.
 */
test.use({ baseURL: WEB_URL });

test('a host’s card says what its runner finds wrong, and looks again', async ({ page }) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetproblems');
  const [box] = await pairedHosts(api, 1, 'problems');

  await signInAs(page, user);
  await page.goto('/settings/hosts');
  const problems = page.getByTestId('host-card').getByRole('listitem');
  await expect(problems.filter({ hasText: 'The runner won’t start again on its own' })).toHaveCount(
    1,
  );
  const crashed = problems.filter({ hasText: 'The runner crashed this week' });
  await expect(crashed).toHaveCount(0);

  box.host.exec(
    `printf 'SIGABRT: abort\\n' > "$HOME/.oppenheimer/log/crash-$(date -u +%Y%m%dT%H%M%SZ).txt"`,
  );
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(crashed).toContainText('SIGABRT');
  await expect(crashed).toContainText('oppenheimer-runner doctor --report');
});
