import { Logger } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import { QueryFailedError } from 'typeorm';
import type { RunnerLink } from '../../links/application/link-registry.port';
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
  const ask = { requestId: 'ask-1', prompt: 'write to Ana' } as unknown as SessionSpawnMessage;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => error.mockRestore());

  async function refusedWith(failure: Error) {
    const send = vi.fn();
    const processor = new SessionSpawnProcessor({ spawn: vi.fn().mockRejectedValue(failure) });
    await processor.onSpawn({ hostId: 'host-1', send } as unknown as RunnerLink, ask);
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

  it('logs nothing for a refusal it answers with its catalog code', async () => {
    const send = await refusedWith(new AppError(SessionErrors.TOO_MANY_CHILDREN));

    expect(error).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ code: SessionErrors.TOO_MANY_CHILDREN.code }),
    );
  });
});
