import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { type FleetHost, pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession } from '../../support/sessions';

/**
 * "Show sessions in the Claude app", from the account's switch to a Claude
 * Code launch on a real runner.
 *
 * The parts are unit-tested on each side (the entity's event, the resolver's
 * choice of hosts, the relay adapter's capability gate, the runner's link
 * handler and launch). What only a real runner shows is that they meet: the
 * `PUT` reaches a host already online through the outbox and the link, a host
 * that pairs afterwards takes it at its hello, the runner's own file says so,
 * and the next Claude Code window 0 starts with `--remote-control <name>`.
 * Every host's `claude` is a shim (`e2e/fleet/claude`) whose `--help` lists
 * the flag and which logs each argv to ~/claude-argv.log.
 */
test.describe.configure({ timeout: 240_000 });

/** What `runner remote-control` says on the host: `on` or `off`. */
function switchOn(host: FleetHost): boolean {
  return /remote control: on/.test(host.exec('runner remote-control'));
}

test('the account’s switch reaches its hosts, now and at their next hello, and the next Claude Code launch', async () => {
  const { api } = await signedUpContext('fleetrc');
  const installationId = await connectInstallation(api);
  const [first] = await pairedHosts(api, 1, 'rc');
  expect(switchOn(first.host)).toBe(false);

  const on = await api.put('/api/v1/profile/claude-remote-control', { data: { enabled: true } });
  expect(on.status()).toBe(200);
  expect(((await on.json()) as { claudeRemoteControl: boolean }).claudeRemoteControl).toBe(true);
  const read = await api.get('/api/v1/profile/settings');
  expect(((await read.json()) as { claudeRemoteControl: boolean }).claudeRemoteControl).toBe(true);

  // A host online when the switch moved hears it over the link.
  await expect.poll(() => switchOn(first.host), { timeout: 30_000 }).toBe(true);

  // A host paired after the change takes it at its hello.
  const [second] = await pairedHosts(api, 1, 'rc-later');
  await expect.poll(() => switchOn(second.host), { timeout: 30_000 }).toBe(true);

  // The next Claude Code session on it is started with Remote Control, named
  // after the session.
  await createSession(api, first.id, installationId);
  await expect
    .poll(() => first.host.exec('cat "$HOME/claude-argv.log" 2>/dev/null || true'), {
      timeout: 120_000,
    })
    .toMatch(/--remote-control \S+/);

  const off = await api.put('/api/v1/profile/claude-remote-control', { data: { enabled: false } });
  expect(off.status()).toBe(200);
  await expect.poll(() => switchOn(first.host), { timeout: 30_000 }).toBe(false);
  await expect.poll(() => switchOn(second.host), { timeout: 30_000 }).toBe(false);
});
