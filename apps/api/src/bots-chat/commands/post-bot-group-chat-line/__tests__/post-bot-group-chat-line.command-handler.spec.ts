/**
 * A line of the person's in their group chat: stored, then the room goes on;
 * refused, with nothing written, in a room that is someone else's or naming
 * a bot that is not in the room. Who answers it is the room resolver's spec.
 */
import type { AccessScope } from '@oppenheimer/backend-authz';
import { BotGroupChatMembersResolver } from '../../../application/bot-group-chat-members.resolver';
import type { BotGroupChatRoomResolver } from '../../../application/bot-group-chat-room.resolver';
import type { BotGroupChatRepositoryPort } from '../../../database/bot-group-chat.repository.port';
import { BotGroupChatEntity } from '../../../domain/bot-group-chat.entity';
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
    insertLine: vi.fn(async () => true),
  } satisfies Partial<BotGroupChatRepositoryPort>;
  const room = { advance: vi.fn(async () => undefined) };
  const handler = new PostBotGroupChatLineCommandHandler(
    chats as unknown as BotGroupChatRepositoryPort,
    new BotGroupChatMembersResolver(
      chats as unknown as BotGroupChatRepositoryPort,
      {
        bot: vi.fn(),
      } as never,
    ),
    room as unknown as BotGroupChatRoomResolver,
  );
  const post = (userId: string, mentions: string[]) =>
    handler.execute(
      new PostBotGroupChatLineCommand({
        scope: scope(userId),
        groupChatId: chat.id,
        input: { content: 'Hi', mentions },
      }),
    );
  return { chats, room, post };
}

describe('PostBotGroupChatLineCommandHandler', () => {
  // What breaks this: a line stored but nobody asked to answer it.
  it('stores the line, naming members by id, and has the room go on', async () => {
    const { chats, room, post } = setup();
    await post('owner-1', ['bot-bea']);
    expect(chats.insertLine.mock.calls[0]?.[0]).toMatchObject({
      author: 'owner',
      content: 'Hi',
      mentions: ['bot-bea'],
    });
    expect(room.advance).toHaveBeenCalledWith('org-1', chat.id, expect.anything());
  });

  // What breaks this: a mention of a bot outside the room queuing it anyway.
  it('refuses a mention of a bot not in the room with BOTS_055 and writes nothing', async () => {
    const { chats, room, post } = setup();
    await expect(post('owner-1', ['bot-cy'])).rejects.toMatchObject({ code: 'BOTS_055' });
    expect(chats.insertLine).not.toHaveBeenCalled();
    expect(room.advance).not.toHaveBeenCalled();
  });

  // What breaks this: another member of the workspace writing to this person's bots.
  it("answers BOTS_054 in another person's room and writes nothing", async () => {
    const { chats, post } = setup();
    await expect(post('someone-else', [])).rejects.toMatchObject({ code: 'BOTS_054' });
    expect(chats.insertLine).not.toHaveBeenCalled();
  });
});
