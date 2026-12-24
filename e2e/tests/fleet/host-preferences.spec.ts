import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';

/**
 * A host's preferences, chosen through the API, on a real runner: the change
 * goes down the link, the runner saves it in its own config.json, and the read
 * that follows asks the runner again and gets it back. The route takes none
 * of the bots' switches. What breaks this: the runner not naming
 * `host.preferences`, the fields lost on the wire, or the choice answered but
 * never written on the host.
 */
test.describe.configure({ timeout: 180_000 });

test('a host keeps the settings chosen for it from the console', async () => {
  const { api } = await signedUpContext('fleetprefs');
  const [box] = await pairedHosts(api, 1, 'prefs');

  const before = await api.get(`/api/v1/hosts/${box.id}/preferences`);
  expect(before.status(), await before.text()).toBe(200);
  expect(await before.json()).toMatchObject({
    idleStop: 'default',
    whatsapp: 'default',
    releaseChannel: 'stable',
  });

  const changed = await api.put(`/api/v1/hosts/${box.id}/preferences`, {
    data: { idleStop: '4h', whatsapp: 'off', releaseChannel: 'beta' },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  expect(await changed.json()).toMatchObject({
    idleStop: '4h',
    whatsapp: 'off',
    releaseChannel: 'beta',
    pinned: [],
  });

  const me = (await (await api.get('/api/v1/users/me')).json()) as { id: string };
  const config = JSON.parse(box.host.exec(`cat ~/.oppenheimer/identities/${me.id}/config.json`));
  expect(config).toMatchObject({
    channel: 'beta',
    preferences: { RUNNER_IDLE_STOP: '4h', RUNNER_WHATSAPP: 'off' },
  });

  const after = await api.get(`/api/v1/hosts/${box.id}/preferences`);
  expect(await after.json()).toMatchObject({ idleStop: '4h', whatsapp: 'off' });

  const switches = await api.put(`/api/v1/hosts/${box.id}/preferences`, {
    data: { execMode: 'full' },
  });
  expect(switches.status()).toBe(400);
});
