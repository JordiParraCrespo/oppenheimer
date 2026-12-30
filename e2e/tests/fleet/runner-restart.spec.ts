import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { type FleetHost, pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession, waitForLifecycle } from '../../support/sessions';

/**
 * A runner that dies at a bad moment, on a real host: while a session is
 * being created, and with its session list damaged. The session must come
 * back with its first task, and a session it forgot must end when it is
 * deleted, not only read as deleted. A create cut short by a person's stop or
 * delete is the same create, without the runner dying.
 */
test.describe.configure({ timeout: 180_000 });

const FIRST_TASK = 'fix the empty wallet screen';

/** The tmux sessions up on the host, by name. */
function terminals(host: FleetHost): string[] {
  return host
    .exec(`tmux -L oppenheimer list-sessions -F '#{session_name}' 2>/dev/null || true`)
    .split('\n')
    .filter(Boolean);
}

/** Every clone hangs until the returned release: its remote is an ssh that only sleeps. */
function stallClones(host: FleetHost): () => void {
  host.exec(`git config --global url.ssh://stalled/.insteadOf https://github.com/acme-labs/`);
  host.exec(`git config --global core.sshCommand 'sleep 120; false'`);
  return () => {
    host.exec(`git config --global --remove-section url.ssh://stalled/`);
    host.exec(`git config --global --unset core.sshCommand`);
  };
}

test('a session whose runner is killed mid-create starts on its first task', async () => {
  const { api } = await signedUpContext('fleetcut');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'cut');

  const release = stallClones(box.host);
  const id = await createSession(api, box.id, installationId, { prompt: FIRST_TASK });
  await expect.poll(() => terminals(box.host), { timeout: 60_000 }).toContain(`opp-${id}`);
  release();
  box.host.killRunner();

  // The row opened with the terminal, so the console shows a stopped session
  // and restarts it.
  await expect
    .poll(async () => (await waitForLifecycle(api, id, 'open')).stoppedAt, { timeout: 60_000 })
    .not.toBeNull();
  expect((await api.post(`/api/v1/sessions/${id}/restart`)).status()).toBeLessThan(300);

  const starts = () =>
    box.host.exec(`grep -c '${FIRST_TASK}' "$HOME/claude-argv.log" 2>/dev/null || true`).trim();
  await expect.poll(starts, { timeout: 60_000 }).toBe('1');
  expect((await waitForLifecycle(api, id, 'open')).stoppedAt).toBeNull();
});

test('a session stuck in its clone stops and closes at once', async () => {
  const { api } = await signedUpContext('fleetstuck');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'stuck');

  // Every clone waits two minutes, well past the time each step gets here.
  const release = stallClones(box.host);
  const ends = { timeout: 15_000 };
  const kept = await createSession(api, box.id, installationId, { prompt: FIRST_TASK });
  await expect.poll(() => terminals(box.host), { timeout: 60_000 }).toContain(`opp-${kept}`);
  expect((await api.post(`/api/v1/sessions/${kept}/stop`)).status()).toBeLessThan(300);
  await expect.poll(() => terminals(box.host), ends).not.toContain(`opp-${kept}`);

  // Stopped before its runner has said anything of it, it is stopped too, not
  // left starting for the next hello to launch.
  const early = await createSession(api, box.id, installationId, { prompt: 'too soon' });
  expect((await api.post(`/api/v1/sessions/${early}/stop`)).status()).toBeLessThan(300);
  await expect
    .poll(async () => (await waitForLifecycle(api, early, 'open', ends.timeout)).stoppedAt, ends)
    .not.toBeNull();

  const dropped = await createSession(api, box.id, installationId, { prompt: 'never mind' });
  await expect.poll(() => terminals(box.host), ends).toContain(`opp-${dropped}`);
  expect((await api.delete(`/api/v1/sessions/${dropped}`)).status()).toBeLessThan(300);
  await waitForLifecycle(api, dropped, 'resolved', ends.timeout);
  expect(terminals(box.host)).not.toContain(`opp-${dropped}`);

  // The stopped one is stopped, not failed, and starts on its task.
  release();
  const stopped = await waitForLifecycle(api, kept, 'open');
  expect(stopped.stoppedAt).not.toBeNull();
  expect((await api.post(`/api/v1/sessions/${kept}/restart`)).status()).toBeLessThan(300);
  const starts = () =>
    box.host.exec(`grep -c '${FIRST_TASK}' "$HOME/claude-argv.log" 2>/dev/null || true`).trim();
  await expect.poll(starts, { timeout: 60_000 }).toBe('1');
  expect(
    box.host.exec(`grep -cE 'never mind|too soon' "$HOME/claude-argv.log" || true`).trim(),
  ).toBe('0');
});

test('deleting a session its runner forgot ends the agent', async () => {
  const { api } = await signedUpContext('fleetforgot');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'forgot');
  const id = await createSession(api, box.id, installationId);
  await waitForLifecycle(api, id, 'open');

  // Its file and the list are both damaged while no runner holds them, so the
  // next one has nothing to know the session by.
  const list = box.host.exec(`find "$HOME" -name sessions.json -path '*state*' 2>/dev/null`).trim();
  expect(list).not.toBe('');
  const file = list.replace(/\.json$/, `/${id}.json`);
  box.host.killRunner();
  box.host.exec(`test -f '${file}' && printf '{' > '${file}' && printf '{' > '${list}'`);
  await expect
    .poll(() => box.host.exec(`ls '${file}'.damaged-* 2>/dev/null || true`), { timeout: 30_000 })
    .not.toBe('');
  expect(terminals(box.host)).toContain(`opp-${id}`);

  expect((await api.delete(`/api/v1/sessions/${id}`)).status()).toBeLessThan(300);
  await waitForLifecycle(api, id, 'resolved', 60_000);
  expect(terminals(box.host)).not.toContain(`opp-${id}`);
});

test('a runner that crashes keeps the crash, and its log says how each command ended', async () => {
  const { api } = await signedUpContext('fleetcrash');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'crash');
  const id = await createSession(api, box.id, installationId, { prompt: 'a secret plan' });
  await waitForLifecycle(api, id, 'open');
  const line = (...parts: string[]) =>
    box.host
      .logs()
      .split('\n')
      .filter((text) => parts.every((part) => text.includes(part)));
  await expect
    .poll(() => line('command done', 'session.create', id).length, { timeout: 60_000 })
    .toBe(1);

  // SIGABRT is a crash of the Go runtime's own: it prints every goroutine.
  box.host.exec(`pkill -ABRT -u "$(id -u)" -f '^runner run$'`);
  await expect
    .poll(() => line('the runner crashed the last time it ran', 'SIGABRT').length, {
      timeout: 60_000,
    })
    .toBe(1);
  const kept = box.host.exec(`grep -c '^goroutine ' "$HOME"/.oppenheimer/log/crash-*.txt`).trim();
  expect(Number(kept)).toBeGreaterThan(5);
  expect(terminals(box.host)).toContain(`opp-${id}`);

  await expect
    .poll(async () => (await api.post(`/api/v1/sessions/${id}/stop`)).status(), { timeout: 60_000 })
    .toBeLessThan(300);
  await expect
    .poll(() => line('command done', 'session.stop', id).length, { timeout: 60_000 })
    .toBe(1);
  expect(line('a secret plan')).toEqual([]);

  // The doctor tells the crash, from the runner that came back, and its report
  // holds what a bug needs. A fleet host has no service, which is a fault.
  const doctor = JSON.parse(
    box.host.exec(`runner doctor --json --report "$HOME/report.txt" || true`),
  ) as { running: boolean; findings: { check: string; status: string; code?: string }[] };
  expect(doctor.running).toBe(true);
  const found = doctor.findings.map(({ check, status, code }) => `${check}: ${code ?? status}`);
  expect(found).toEqual(
    expect.arrayContaining(['link: ok', 'saving sessions: ok', 'crashes: DOCTOR_015']),
  );
  const report = box.host.exec(`cat "$HOME/report.txt"`);
  for (const part of ['SIGABRT', 'goroutine profile']) expect(report).toContain(part);
  expect(report).not.toContain('a secret plan');
});
