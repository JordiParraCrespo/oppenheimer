import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { query } from '../../support/db';
import { type FleetHost, pairedHosts, waitForHost } from '../../support/fleet';
import { connectInstallation, createSession, waitForLifecycle } from '../../support/sessions';

/**
 * Stop pressed while the session's host is away, on a real runner. The stop
 * used to be lost with the link: the console said Stopped and the agent went
 * on working, or a session its host had never had started when it came back.
 * Skips where a host has no network of its own to lose.
 */
test.describe.configure({ timeout: 240_000 });

const FIRST_TASK = 'delete the old branches';

function terminals(host: FleetHost): string {
  return host.exec(`tmux -L oppenheimer list-sessions -F '#{session_name}' 2>/dev/null || true`);
}

async function offline(api: APIRequestContext, host: FleetHost): Promise<() => Promise<void>> {
  const { cutLink, restoreLink } = host;
  test.skip(!cutLink || !restoreLink, 'this host has no network of its own to cut');
  cutLink?.();
  await waitForHost(api, host, false, 90_000);
  return async () => {
    restoreLink?.();
    await waitForHost(api, host, true, 90_000);
  };
}

test('a stop pressed while the host is away ends the agent when it is back', async () => {
  const { api } = await signedUpContext('fleetstop');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'stop');
  const id = await createSession(api, box.id, installationId);
  await waitForLifecycle(api, id, 'open');
  await expect.poll(() => terminals(box.host), { timeout: 60_000 }).toContain(`opp-${id}`);

  const back = await offline(api, box.host);
  expect((await api.post(`/api/v1/sessions/${id}/stop`)).status()).toBeLessThan(300);
  expect(terminals(box.host)).toContain(`opp-${id}`);
  await back();

  await expect.poll(() => terminals(box.host), { timeout: 60_000 }).not.toContain(`opp-${id}`);
  expect((await waitForLifecycle(api, id, 'open')).stoppedAt).not.toBeNull();
});

test('a session stopped before its host had it starts only on Restart, for an account with one name', async () => {
  const { api, userId } = await signedUpContext('fleetoneword');
  // What GitHub and Google leave for a person who goes by one name.
  await query(`UPDATE "user" SET "lastName" = '' WHERE id = $1`, [userId]);
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'oneword');

  const back = await offline(api, box.host);
  const id = await createSession(api, box.id, installationId, { prompt: FIRST_TASK });
  expect((await api.post(`/api/v1/sessions/${id}/stop`)).status()).toBeLessThan(300);
  await back();
  // Two heartbeats past the hello that used to launch it.
  await new Promise((done) => setTimeout(done, 35_000));
  expect(terminals(box.host)).not.toContain(`opp-${id}`);

  expect((await api.post(`/api/v1/sessions/${id}/restart`)).status()).toBeLessThan(300);
  await expect.poll(() => terminals(box.host), { timeout: 60_000 }).toContain(`opp-${id}`);
  await expect
    .poll(() => box.host.exec(`cat "$HOME/claude-argv.log" 2>/dev/null || true`), {
      timeout: 60_000,
    })
    .toContain(FIRST_TASK);
  expect((await waitForLifecycle(api, id, 'open')).stoppedAt).toBeNull();
});
