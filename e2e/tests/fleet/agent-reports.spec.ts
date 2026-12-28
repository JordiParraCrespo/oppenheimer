import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession, waitForLifecycle } from '../../support/sessions';

/**
 * What an agent says of itself (OSC 7501, kept by the runner's `pty` wrapper)
 * reaches the control plane at once, whenever it says it. The runner looks at
 * every screen only each 10 s, which made "needs you" up to 13 s late. The
 * fleet's `claude` hands its pane to a shell, so the words are printed there.
 */
test.describe.configure({ timeout: 180_000 });

test('an agent that waits on the person shows it within seconds', async () => {
  const { api } = await signedUpContext('fleetsays');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'says');
  const id = await createSession(api, box.id, installationId);
  await waitForLifecycle(api, id, 'open');

  const says = (word: string) =>
    box.host.exec(
      `tmux -L oppenheimer send-keys -t opp-${id}:0 "printf '\\\\033]7501;state=${word}\\\\007'" Enter`,
    );
  const state = async () => (await (await api.get(`/api/v1/sessions/${id}`)).json()).state;

  // Three times, each at another moment of the runner's own interval.
  const took: number[] = [];
  for (const settle of [1_000, 3_500, 6_000]) {
    says('working');
    await expect.poll(state, { timeout: 30_000 }).toBe('working');
    await new Promise((resolve) => setTimeout(resolve, settle));
    const from = Date.now();
    says('blocked:kind=permission');
    await expect.poll(state, { timeout: 30_000, intervals: [500] }).toBe('waiting-on-you');
    took.push(Date.now() - from);
  }
  console.log(`needs you, after: ${took.join(', ')} ms`);
  // About 5 s: 3 of them are the runner making sure the agent still waits.
  expect(Math.max(...took)).toBeLessThan(8_000);
});
