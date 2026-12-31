import { emptyScope } from '@oppenheimer/backend-authz';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../__tests__/session-rows.spec-support';
import { sessionCloudChatRepositoryFake } from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { FindCloudChatQuery } from '../find-cloud-chat.query';
import { FindCloudChatQueryHandler } from '../find-cloud-chat.query-handler';

const session = storedSession(testId('cloud-1'), {
  hostId: null,
  place: 'cloud',
  agentSessionId: 'session_01ABCDEFGHJKMNPQRSTVWXYZ',
});

function setup() {
  const chat = sessionCloudChatRepositoryFake({
    findSource: async () => 'browser',
    countLinesBefore: async () => 4,
    findLines: async () => [],
    findReplies: async () => [],
  });
  const handler = new FindCloudChatQueryHandler(
    new SessionLoaderResolver(
      workSessionRepositoryFake({ findOneById: async () => Some(session) }),
    ),
    chat,
  );
  const read = (from: number | undefined) =>
    handler.execute(
      new FindCloudChatQuery({
        scope: emptyScope(testId('user-1'), testId('org-1')),
        sessionId: session.id,
        from,
        limit: 50,
      }),
    );
  return { chat, read };
}

describe('FindCloudChatQueryHandler', () => {
  // What breaks this: a read by the session alone, or with the two ids the wrong
  // way round, which answers an empty chat.
  it('reads the chat of the session’s own workspace, from the place asked for', async () => {
    const { chat, read } = setup();
    await read(7);
    expect(chat.findSource).toHaveBeenCalledWith('org-1', 'cloud-1');
    expect(chat.countLinesBefore).toHaveBeenCalledWith('org-1', 'cloud-1', 7);
    expect(chat.findLines).toHaveBeenCalledWith('org-1', 'cloud-1', 7, 50);
    expect(chat.findReplies).toHaveBeenCalledWith('org-1', 'cloud-1', expect.any(Number));
  });

  it('counts no lines before a chat read from its start', async () => {
    const { chat, read } = setup();
    await read(undefined);
    expect(chat.countLinesBefore).not.toHaveBeenCalled();
    expect(chat.findLines).toHaveBeenCalledWith('org-1', 'cloud-1', undefined, 50);
  });
});
