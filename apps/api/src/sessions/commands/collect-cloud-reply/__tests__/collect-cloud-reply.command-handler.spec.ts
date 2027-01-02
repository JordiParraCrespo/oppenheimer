import { emptyScope } from '@oppenheimer/backend-authz';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { sessionCloudChatRepositoryFake } from '../../../__tests__/sessions-ports.spec-support';
import type { CloudChatReply } from '../../../database/session-cloud-chat.repository.port';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { CollectCloudReplyCommand } from '../collect-cloud-reply.command';
import { CollectCloudReplyCommandHandler } from '../collect-cloud-reply.command-handler';

/**
 * The wait of a long poll. What breaks this: a loop that looks once, one that
 * answers before the time asked, or one the wall clock's correction stretches.
 */
describe('CollectCloudReplyCommandHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const REPLY = { id: 'reply-1', text: 'Also the signup page' } as CloudChatReply;

  function setup(found = true) {
    const session = WorkSessionEntity.requestCloud({
      id: testId('session-1'),
      cloudRun: null,
      organizationId: testId('org-1'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      slug: 'calm-heron-3f9a7k',
      agent: 'claude-code',
      idempotencyKey: null,
    });
    session.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.STARTED,
        payload: { agentSessionId: 'session_01', checkouts: [] },
        occurredAt: new Date(),
      },
    ]);
    const chat = sessionCloudChatRepositoryFake({ collectReply: async () => null });
    const sessions = workSessionRepositoryFake({
      findCloudByCloudIds: async () => (found ? [session] : []),
    });
    const handler = new CollectCloudReplyCommandHandler(sessions, chat);
    const ask = (waitSeconds: number) =>
      handler.execute(
        new CollectCloudReplyCommand({
          scope: emptyScope(testId('user-1'), testId('org-1')),
          cloudSessionId: 'session_01',
          waitSeconds,
        }),
      );
    return { chat, ask };
  }

  it('answers a reply that came by the second look', async () => {
    const { chat, ask } = setup();
    chat.collectReply.mockResolvedValueOnce(null).mockResolvedValueOnce(REPLY);
    const answer = ask(20);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(answer).resolves.toEqual(REPLY);
    expect(chat.collectReply).toHaveBeenCalledTimes(2);
  });

  it('answers none at the deadline and not before, whatever the wall clock does', async () => {
    const { ask } = setup();
    const answered = vi.fn();
    const answer = ask(3).then(answered);
    await vi.advanceTimersByTimeAsync(1500);
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(1499);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await answer;
    expect(answered).toHaveBeenCalledWith(null);
  });

  it('refuses a session the workspace does not have, and collects nothing', async () => {
    const { chat, ask } = setup(false);
    await expect(ask(0)).rejects.toMatchObject({ code: 'SESSIONS_053' });
    expect(chat.collectReply).not.toHaveBeenCalled();
  });
});
