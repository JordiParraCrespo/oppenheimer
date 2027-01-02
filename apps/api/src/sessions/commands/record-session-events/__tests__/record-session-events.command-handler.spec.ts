import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../__tests__/session-rows.spec-support';
import { sessionNamingResolverFake } from '../../../__tests__/sessions-collaborators.spec-support';
import { sessionMeterRepositoryFake } from '../../../__tests__/sessions-ports.spec-support';
import type { WorkSessionRepositoryPort } from '../../../database/work-session.repository.port';
import { RecordSessionEventsCommand } from '../record-session-events.command';
import { RecordSessionEventsCommandHandler } from '../record-session-events.command-handler';

const events = [
  {
    idempotencyKey: 'run-1:1',
    kind: 'prompt.first',
    payload: '{"text":"add dark mode"}',
    occurredAt: '2026-09-28T10:00:00.000Z',
  },
  {
    idempotencyKey: 'run-1:2',
    kind: 'agent.observed',
    payload: 'not json',
    occurredAt: '2026-09-28T10:00:01.000Z',
  },
];

function setup(
  appended: Awaited<ReturnType<WorkSessionRepositoryPort['appendEventsForHost']>>,
  batch: typeof events = events,
  hostHoldsSession = true,
) {
  // Only the host path answers: a read before it, or a scoped append, throws here.
  const sessions = workSessionRepositoryFake({ appendEventsForHost: async () => appended });
  const naming = { nameFromBatch: vi.fn().mockResolvedValue(undefined) };
  const meter = { recordForHost: vi.fn().mockResolvedValue(hostHoldsSession) };
  const handler = new RecordSessionEventsCommandHandler(
    sessions,
    sessionNamingResolverFake(naming),
    sessionMeterRepositoryFake(meter),
  );
  const command = new RecordSessionEventsCommand({
    batchId: 'b1',
    sessionId: testId('s1'),
    hostId: testId('h1'),
    events: batch,
  });
  return { sessions, naming, meter, handler, command };
}

describe('RecordSessionEventsCommandHandler', () => {
  it('appends through the host path, with nothing read before the transaction', async () => {
    const session = storedSession(testId('s1'));
    const outcome = { accepted: ['run-1:1', 'run-1:2'], rejected: [], appended: [] };
    const { sessions, naming, handler, command } = setup(Some({ session, outcome }));

    await expect(handler.execute(command)).resolves.toEqual({
      batchId: 'b1',
      accepted: ['run-1:1', 'run-1:2'],
      rejected: [],
    });
    expect(sessions.findOneByIdForMachine).not.toHaveBeenCalled();
    expect(sessions.appendEvents).not.toHaveBeenCalled();
    const [hostId, sessionId, appended] = sessions.appendEventsForHost.mock.calls[0];
    expect([hostId, sessionId]).toEqual(['h1', 's1']);
    expect(appended).toEqual([
      expect.objectContaining({ source: 'runner', payload: { text: 'add dark mode' } }),
      expect.objectContaining({ source: 'runner', payload: { raw: 'not json' } }),
    ]);
    // Naming is handed the session the append built from the locked row.
    expect(naming.nameFromBatch).toHaveBeenCalledWith(session, []);
  });

  it('rejects every key, the same way, when the session is missing or on another host', async () => {
    const { naming, handler, command } = setup(None);
    await expect(handler.execute(command)).resolves.toEqual({
      batchId: 'b1',
      accepted: [],
      rejected: [
        { idempotencyKey: 'run-1:1', reason: 'no such session on this host' },
        { idempotencyKey: 'run-1:2', reason: 'no such session on this host' },
      ],
    });
    expect(naming.nameFromBatch).not.toHaveBeenCalled();
  });

  // Regression: a report a minute written into the session's log, moving its
  // last event; or a host's report stored against a session it does not hold.
  it('sends usage reports to the meter, through the host, and logs only the rest', async () => {
    const usage = {
      idempotencyKey: 'run-1:3',
      kind: 'usage.reported',
      payload: '{"tools":[{"source":"c","hour":3600,"tool":"Bash","calls":1}]}',
      occurredAt: '2026-09-28T10:00:02.000Z',
    };
    const session = storedSession(testId('s1'));
    const outcome = { accepted: ['run-1:1'], rejected: [], appended: [] };
    const { sessions, meter, handler, command } = setup(Some({ session, outcome }), [
      events[0],
      usage,
    ]);

    await expect(handler.execute(command)).resolves.toEqual({
      batchId: 'b1',
      accepted: ['run-1:3', 'run-1:1'],
      rejected: [],
    });
    expect(meter.recordForHost).toHaveBeenCalledWith('h1', 's1', {
      counting: 1,
      tokens: [],
      tools: [{ source: 'c', hour: 3600, tool: 'Bash', calls: 1 }],
      limits: [],
    });
    const [, , logged] = sessions.appendEventsForHost.mock.calls[0];
    expect(logged).toEqual([expect.objectContaining({ kind: 'prompt.first' })]);
  });

  it('refuses a usage report for a session the host does not hold, without touching the log', async () => {
    const usage = {
      ...events[0],
      idempotencyKey: 'run-1:3',
      kind: 'usage.reported',
      payload: '{}',
    };
    const { sessions, handler, command } = setup(None, [usage], false);
    await expect(handler.execute(command)).resolves.toEqual({
      batchId: 'b1',
      accepted: [],
      rejected: [{ idempotencyKey: 'run-1:3', reason: 'no such session on this host' }],
    });
    expect(sessions.appendEventsForHost).not.toHaveBeenCalled();
  });

  it('refuses a usage report that does not read as one, and meters nothing', async () => {
    const usage = {
      ...events[0],
      idempotencyKey: 'run-1:3',
      kind: 'usage.reported',
      payload: '{"tokens":[{"hour":7}]}',
    };
    const { meter, handler, command } = setup(None, [usage]);
    await expect(handler.execute(command)).resolves.toMatchObject({
      accepted: [],
      rejected: [{ idempotencyKey: 'run-1:3', reason: 'not a usage report' }],
    });
    expect(meter.recordForHost).not.toHaveBeenCalled();
  });
});
