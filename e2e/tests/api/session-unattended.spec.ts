import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { query } from '../../support/db';
import { SessionRunner } from '../../support/session-runner';
import { connectInstallation, createSession } from '../../support/sessions';

/**
 * Every open session either moves or is closed: one quiet past the threshold
 * (10 minutes on the stack) is unattended whatever its state, unless its
 * agent is working or the person muted it, and the mute is the API's, per
 * person, so every client reads the same one.
 *
 * The rule is proved over every state in `session-unattended.spec.ts`; what
 * is proved here is that the fold, the read and the mute route agree over a
 * real link, with the log back-dated the way a runner reports it.
 */

interface Unattended {
  key: string;
  since: string;
  afterMinutes: number;
}

interface Session {
  id: string;
  muted: boolean;
  unattended: Unattended | null;
}

let api: APIRequestContext;
let runner: SessionRunner;
let installationId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // Pairing waits out the shared registration limit when other files spent it.
  test.setTimeout(180_000);
  ({ api } = await signedUpContext('unattended'));
  runner = await SessionRunner.pair(api, 'Quiet box');
  installationId = await connectInstallation(api);
});

test.afterAll(async () => {
  runner?.close();
  await api?.dispose();
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

async function session(id: string): Promise<Session> {
  const read = await api.get(`/api/v1/sessions/${id}`);
  expect(read.status(), await read.text()).toBe(200);
  return (await read.json()) as Session;
}

async function listed(id: string): Promise<Session | undefined> {
  const read = await api.get('/api/v1/sessions?limit=100');
  expect(read.status(), await read.text()).toBe(200);
  return ((await read.json()) as { data: Session[] }).data.find((row) => row.id === id);
}

async function setMuted(id: string, muted: boolean): Promise<Session> {
  const put = await api.put(`/api/v1/sessions/${id}/mute`, {
    data: { muted },
    failOnStatusCode: false,
  });
  expect(put.status(), await put.text()).toBe(200);
  return (await put.json()) as Session;
}

/** A session on the fake runner, its log reported as `events` after the request. */
async function sessionWith(events: Parameters<SessionRunner['report']>[1]): Promise<string> {
  const id = await createSession(api, runner.hostId, installationId, { agent: 'shell' });
  await runner.report(id, events);
  return id;
}

const started = (minutes: number) => ({ kind: 'session.started', occurredAt: ago(minutes) });
const observed = (state: string, minutes: number) => ({
  kind: 'agent.observed',
  payload: { state },
  occurredAt: ago(minutes),
});

test('a just-requested session is not unattended yet, and has its idle check staged', async () => {
  const id = await createSession(api, runner.hostId, installationId, { agent: 'shell' });
  const read = await session(id);
  expect(read).toMatchObject({ muted: false, unattended: null });
  // The check is staged by a handler of the request's domain event, which the
  // outbox relay delivers after the request has answered: under a full suite
  // that lands after a single read, so the read waits for it.
  const staged = () =>
    query<{ availableAt: Date; payload: { activitySeq: number } }>(
      `SELECT "availableAt", payload FROM outbox_message
        WHERE topic = 'session-idle-checks' AND "aggregateId" = $1`,
      [id],
    );
  await expect
    .poll(async () => (await staged()).length, { message: 'an idle check for the request' })
    .toBe(1);
  const [job] = await staged();
  expect(job.payload.activitySeq).toBe(1);
  expect(new Date(job.availableAt).getTime()).toBeGreaterThan(Date.now() + 8 * 60_000);
});

test('an idle session quiet past the threshold is unattended since it went idle', async () => {
  const id = await sessionWith([started(60), observed('working', 45), observed('idle', 30)]);
  const { unattended } = await session(id);
  expect(unattended).toMatchObject({ afterMinutes: 10 });
  expect(unattended?.key).toMatch(new RegExp(`^unattended:${id}:`));
  expect(Date.now() - new Date(unattended?.since ?? 0).getTime()).toBeGreaterThan(29 * 60_000);
});

test('a blocked session is unattended since it blocked', async () => {
  const id = await sessionWith([started(540), observed('working', 490), observed('blocked', 480)]);
  const { unattended } = await session(id);
  expect(unattended).not.toBeNull();
  expect(Math.round((Date.now() - new Date(unattended?.since ?? 0).getTime()) / 60_000)).toBe(480);
});

test('a stopped session is unattended since it stopped', async () => {
  const id = await sessionWith([
    started(600),
    observed('working', 570),
    { kind: 'session.stopped', occurredAt: ago(540) },
  ]);
  const { unattended } = await session(id);
  expect(unattended).not.toBeNull();
  expect(Math.round((Date.now() - new Date(unattended?.since ?? 0).getTime()) / 60_000)).toBe(540);
});

test('a session whose agent is working is never unattended, however long it runs', async () => {
  const id = await sessionWith([started(180), observed('working', 170)]);
  expect((await session(id)).unattended).toBeNull();
});

test('a muted session is not unattended for its person, on every read, until unmuted', async () => {
  const id = await sessionWith([started(120), observed('working', 100), observed('blocked', 90)]);
  const before = (await session(id)).unattended;
  expect(before).not.toBeNull();

  expect(await setMuted(id, true)).toMatchObject({ muted: true, unattended: null });
  expect(await session(id)).toMatchObject({ muted: true, unattended: null });
  expect(await listed(id)).toMatchObject({ muted: true, unattended: null });
  // Muting twice is the same mute.
  expect(await setMuted(id, true)).toMatchObject({ muted: true, unattended: null });

  // Unmuting brings back the same reminder, so a client that had put it away keeps it away.
  expect(await setMuted(id, false)).toMatchObject({
    muted: false,
    unattended: { key: before?.key },
  });
  expect(await listed(id)).toMatchObject({ muted: false, unattended: { key: before?.key } });
});

test('a session in another workspace cannot be muted', async () => {
  const { api: stranger } = await signedUpContext('unattended-stranger');
  const id = await createSession(api, runner.hostId, installationId, { agent: 'shell' });
  const put = await stranger.put(`/api/v1/sessions/${id}/mute`, {
    data: { muted: true },
    failOnStatusCode: false,
  });
  expect(put.status()).toBe(404);
  await stranger.dispose();
});
