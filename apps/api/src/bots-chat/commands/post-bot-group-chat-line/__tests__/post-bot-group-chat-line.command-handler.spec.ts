/**
 * A line of the person's in their group chat: stored with what its
 * credential may do, then the room goes on; refused, with nothing written, in a room that is someone else's or naming
 * a bot that is not in the room. Who answers it is the room resolver's spec.
 */
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Scope } from '@oppenheimer/shared';
import { BotGroupChatMembersResolver } from '../../../application/bot-group-chat-members.resolver';
import type { BotGroupChatRoomResolver } from '../../../application/bot-group-chat-room.resolver';
import type { BotGroupChatRepositoryPort } from '../../../database/bot-group-chat.repository.port';
import { BotGroupChatEntity } from '../../../domain/bot-group-chat.entity';
import type { BotGroupChatLine } from '../../../domain/bot-group-chat.policy';
import { PostBotGroupChatLineCommand } from '../post-bot-group-chat-line.command';
import { PostBotGroupChatLineCommandHandler } from '../post-bot-group-chat-line.command-handler';

const chat = BotGroupChatEntity.createNew({
  organizationId: 'org-1',
  createdByUserId: 'owner-1',
  name: 'Launch',
  memberIds: ['bot-ada', 'bot-bea'],
  now: new Date(0),
});

function scope(userId: string): AccessScope {
  return { organizationId: 'org-1', userId } as AccessScope;
}

function setup() {
  const chats = {
    findOne: vi.fn(async () => chat),
  } satisfies Partial<BotGroupChatRepositoryPort>;
  const room = {
    post: vi.fn(async (_chat: BotGroupChatEntity, _line: BotGroupChatLine) => true),
    advance: vi.fn(async () => undefined),
  };
  const handler = new PostBotGroupChatLineCommandHandler(
    new BotGroupChatMembersResolver(
      chats as unknown as BotGroupChatRepositoryPort,
      {
        bot: vi.fn(),
      } as never,
    ),
    room as unknown as BotGroupChatRoomResolver,
  );
  const post = (userId: string, mentions: string[], credentialScopes: Scope[] | null = null) =>
    handler.execute(
      new PostBotGroupChatLineCommand({
        scope: scope(userId),
        groupChatId: chat.id,
        input: { content: 'Hi', mentions },
        credentialScopes,
      }),
    );
  return { room, post };
}

describe('PostBotGroupChatLineCommandHandler', () => {
  // What breaks this: a line stored but nobody asked to answer it.
  it('stores the line, naming members by id, and has the room go on', async () => {
    const { room, post } = setup();
    await post('owner-1', ['bot-bea']);
    expect(room.post.mock.calls[0]?.[1]).toMatchObject({
      author: 'owner',
      content: 'Hi',
      mentions: ['bot-bea'],
      credentialScopes: null,
    });
    expect(room.advance).toHaveBeenCalledWith('org-1', chat.id, expect.anything());
  });

  // What breaks this: a token for "edit my bots" running the room's bots with the owner's whole reach.
  it("keeps a token's scopes on its line, for the turns the line owes", async () => {
    const { room, post } = setup();
    await post('owner-1', [], ['bots:write']);
    expect(room.post.mock.calls[0]?.[1]).toMatchObject({ credentialScopes: ['bots:write'] });
  });

  // What breaks this: a mention of a bot outside the room queuing it anyway.
  it('refuses a mention of a bot not in the room with BOTS_055 and writes nothing', async () => {
    const { room, post } = setup();
    await expect(post('owner-1', ['bot-cy'])).rejects.toMatchObject({ code: 'BOTS_055' });
    expect(room.post).not.toHaveBeenCalled();
    expect(room.advance).not.toHaveBeenCalled();
  });

  // What breaks this: another member of the workspace writing to this person's bots.
  it("answers BOTS_054 in another person's room and writes nothing", async () => {
    const { room, post } = setup();
    await expect(post('someone-else', [])).rejects.toMatchObject({ code: 'BOTS_054' });
    expect(room.post).not.toHaveBeenCalled();
  });
});
