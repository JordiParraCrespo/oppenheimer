import { Logger } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import { QueryFailedError } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { runnerLinkFake } from '../../links/__tests__/runner-link.spec-support';
import { sessionSpawnFake } from '../../sessions/__tests__/sessions-ports.spec-support';
import { SessionErrors } from '../../sessions/domain/sessions.errors';
import { SessionSpawnProcessor } from '../infrastructure/session-spawn.processor';

/**
 * What a child that could not be started logs. What breaks this: the error
 * object in the record (a database error carries the statement's parameters,
 * the child's prompt among them), a lost stack, or a line for a refusal,
 * which is the agent's to read. The frames themselves are
 * `relay.gateways.spec.ts`.
 */
describe('what a session.spawn logs', () => {
  const ask: SessionSpawnMessage = {
    type: 'session.spawn',
    requestId: 'ask-1',
    parentSessionId: testId('session-1'),
    agent: 'claude-code',
    prompt: 'write to Ana',
    folder: '/srv/app',
    outliveParent: false,
    quiet: false,
    keep: false,
  };
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => error.mockRestore());

  async function refusedWith(failure: Error) {
    const send = vi.fn();
    const processor = new SessionSpawnProcessor(
      sessionSpawnFake({
        spawn: async () => {
          throw failure;
        },
      }),
    );
    await processor.onSpawn(runnerLinkFake({ hostId: testId('host-1'), send }), ask);
    return send;
  }

  it('errors once with the host and the stack, never the statement’s parameters', async () => {
    const failure = new QueryFailedError('INSERT', ['write to Ana'], new Error('db down'));

    const send = await refusedWith(failure);

    expect(error.mock.calls).toStrictEqual([
      [{ message: 'a child could not be started', hostId: 'host-1' }, failure.stack],
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toContain('write to Ana');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ code: SessionErrors.CHILD_FAILED.code }),
    );
  });

  // What breaks it: a detail over the wire's 500 characters, which the runner refuses whole.
  it('cuts a refusal’s detail to what the message carries', async () => {
    const send = await refusedWith(
      new AppError(SessionErrors.TOO_MANY_CHILDREN, { detail: 'd'.repeat(501) }),
    );

    expect(send).toHaveBeenCalledWith(expect.objectContaining({ detail: 'd'.repeat(500) }));
  });

  it('logs nothing for a refusal it answers with its catalog code', async () => {
    const send = await refusedWith(new AppError(SessionErrors.TOO_MANY_CHILDREN));

    expect(error).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ code: SessionErrors.TOO_MANY_CHILDREN.code }),
    );
  });
});
