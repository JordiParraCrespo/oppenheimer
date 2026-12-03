/**
 * A group chat's room at work, over doubles of its ports: one member answers
 * at a time, the room waits while one is answering, a bot's naming is held
 * to its chain (a refusal moves on to the next member owed), and an ended
 * turn's answer is posted with the members it names. Who is owed what is
 * `bot-group-chat.policy.spec.ts`; the SQL is the module's integration spec.
 */
import { BOT_AVATAR_COLORS } from '@oppenheimer/shared';
import { BotEntity } from '../../../bots/domain/bot.entity';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { BotGroupChatEntity } from '../../domain/bot-group-chat.entity';
import { type BotGroupChatLine, botLine, ownerLine } from '../../domain/bot-group-chat.policy';
import { BotTurnEntity } from '../../domain/bot-turn.entity';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { BotGroupChatRoomResolver } from '../bot-group-chat-room.resolver';
import type { BotModelAccessResolver } from '../bot-model-access.resolver';

const ORG = 'org-1';
const OWNER = 'owner-1';

function bot(id: string, name: string, createdByUserId = OWNER): BotEntity {
  return BotEntity.create({
    id,
    props: {
      organizationId: ORG,
      createdByUserId,
      name,
      description: '',
      avatarColor: BOT_AVATAR_COLORS[0],
      groupId: null,
      position: 0,
      homeHostId: null,
      provider: 'glm',
      model: null,
      effort: null,
      permission: 'auto',
      learnAutomatically: true,
    },
  });
}

const ada = bot('bot-ada', 'Ada');
const bea = bot('bot-bea', 'Bea');
const chat = BotGroupChatEntity.createNew({
  organizationId: ORG,
  createdByUserId: OWNER,
  name: 'Launch',
  memberIds: [ada.id, bea.id],
  now: new Date(0),
});

function setup(options: {
  lines: BotGroupChatLine[];
  working?: string[];
  bots?: BotEntity[];
  chain?: 'allow' | 'refuse';
  namingTurn?: BotTurnEntity | null;
}) {
  const bots = options.bots ?? [ada, bea];
  const chats = {
    findForRun: vi.fn(async () => chat),
    findByConversation: vi.fn(async () => chat),
    findTurns: vi.fn(async () =>
      (options.working ?? []).map((botId) => ({ botId, lastTurnAt: new Date(0), working: true })),
    ),
    findRecentLines: vi.fn(async () => options.lines),
    conversationFor: vi.fn(async (_org: string, _chat: string, botId: string) => `conv-${botId}`),
    insertLine: vi.fn(async (_line: BotGroupChatLine) => true),
    withRoomLock: vi.fn(<T>(_org: string, _chat: string, work: () => Promise<T>) => work()),
  } satisfies Partial<BotGroupChatRepositoryPort>;
  const queued: BotTurnEntity[] = [];
  const turns = {
    findForRun: vi.fn(async () => {
      const { None, Some } = await import('oxide.ts');
      return options.namingTurn ? Some(options.namingTurn) : None;
    }),
    enqueueOnce: vi.fn(async (turn: BotTurnEntity) => {
      queued.push(turn);
      return { outcome: 'staged' as const, turnId: turn.id };
    }),
    enqueueFromBot: vi.fn(async (turn: BotTurnEntity) => {
      if (options.chain === 'refuse') return { outcome: 'refused' as const, refusal: 'too deep' };
      queued.push(turn);
      return { outcome: 'staged' as const };
    }),
  };
  const messages = {
    findTurnLines: vi.fn(async () => [
      { role: 'assistant', content: 'Ready. @Bea can you check the copy?' },
    ]),
  };
  const stream = { publish: vi.fn(async () => undefined) };
  const access = {
    findBot: vi.fn(async (_org: string, id: string) => bots.find((each) => each.id === id) ?? null),
  };
  const resolver = new BotGroupChatRoomResolver(
    chats as unknown as BotGroupChatRepositoryPort,
    turns as unknown as BotTurnRepositoryPort,
    messages as unknown as BotMessageRepositoryPort,
    stream as unknown as BotStreamPort,
    access as unknown as BotModelAccessResolver,
  );
  return { resolver, chats, turns, stream, queued };
}

function said(content: string, mentions: string[] = []): BotGroupChatLine {
  return ownerLine({
    organizationId: ORG,
    groupChatId: chat.id,
    userId: OWNER,
    content,
    mentions,
    credentialScopes: null,
    now: new Date(Date.UTC(2026, 11, 3, 12)),
  });
}

describe('BotGroupChatRoomResolver', () => {
  // What breaks this: every member queued at once, so none reads what the others said.
  it("queues one member at a time, the first the person's line owes, with the line to read", async () => {
    const { resolver, queued, stream } = setup({ lines: [said('Morning all')] });
    await resolver.advance(ORG, chat.id, null);
    expect(queued.map((turn) => [turn.botId, turn.origin, turn.lane])).toEqual([
      [ada.id, 'group_chat', 'owner'],
    ]);
    expect(stream.publish).toHaveBeenCalledWith(ada.id, {
      type: 'turn',
      turnId: queued[0]?.id,
      status: 'queued',
    });
  });

  // What breaks this: a token for "edit my bots" running the room's bots with the owner's whole reach.
  it("runs a line's turns within the scopes of the credential that wrote it", async () => {
    const line = ownerLine({
      organizationId: ORG,
      groupChatId: chat.id,
      userId: OWNER,
      content: 'Morning all',
      mentions: [],
      credentialScopes: ['bots:write'],
      now: new Date(),
    });
    const { resolver, queued, chats } = setup({ lines: [line] });
    await resolver.advance(ORG, chat.id, null);
    expect(queued[0]?.credentialScopes).toEqual(['bots:write']);
    expect(chats.withRoomLock).toHaveBeenCalledWith(ORG, chat.id, expect.any(Function));
  });

  // What breaks this: a second member queued while the first is still answering.
  it('waits while a member is answering', async () => {
    const { resolver, turns } = setup({ lines: [said('Morning all')], working: [ada.id] });
    await resolver.advance(ORG, chat.id, null);
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(turns.enqueueFromBot).not.toHaveBeenCalled();
  });

  // What breaks this: a bot another person made answering in this person's room.
  it('leaves out a member someone else made', async () => {
    const { resolver, queued } = setup({
      lines: [said('Morning all')],
      bots: [bot(ada.id, 'Ada', 'someone-else'), bea],
    });
    await resolver.advance(ORG, chat.id, null);
    expect(queued.map((turn) => turn.botId)).toEqual([bea.id]);
  });

  // What breaks this: two bots naming each other forever, or the room stalling on a refusal.
  it("holds a bot's naming to its chain, and moves on when the chain refuses", async () => {
    const naming = BotTurnEntity.queue({
      organizationId: ORG,
      botId: ada.id,
      requestedByUserId: OWNER,
      provider: 'glm',
      model: 'glm-4.6',
      effort: null,
      chainDepth: 3,
    });
    const line = botLine({
      organizationId: ORG,
      groupChatId: chat.id,
      botId: ada.id,
      turnId: naming.id,
      kind: 'message',
      content: '@Bea check this',
      mentions: [bea.id],
      now: new Date(),
    });
    const refused = setup({ lines: [line], namingTurn: naming, chain: 'refuse' });
    await refused.resolver.advance(ORG, chat.id, null);
    expect(refused.turns.enqueueFromBot).toHaveBeenCalledOnce();
    expect(refused.queued).toEqual([]);

    const allowed = setup({ lines: [line], namingTurn: naming, chain: 'allow' });
    await allowed.resolver.advance(ORG, chat.id, null);
    expect(allowed.queued.map((turn) => [turn.botId, turn.lane, turn.chainDepth])).toEqual([
      [bea.id, 'bots', 4],
    ]);
  });

  // What breaks this: an answer lost, or a naming stored as a name rather than an id.
  it("posts an ended turn's answer with the members it names, then goes on", async () => {
    const { resolver, chats, stream } = setup({ lines: [] });
    const turn = BotTurnEntity.queueInGroupChat(
      {
        organizationId: ORG,
        botId: ada.id,
        conversationId: `conv-${ada.id}`,
        requestedByUserId: OWNER,
        provider: 'glm',
        model: 'glm-4.6',
        effort: null,
        sourceKey: 'group-chat:line-1',
        credentialScopes: null,
      },
      null,
    );
    turn.start(new Date());
    turn.end('completed', new Date());
    await resolver.answered(turn, null);
    expect(chats.insertLine).toHaveBeenCalledOnce();
    expect(chats.insertLine.mock.calls[0]?.[0]).toMatchObject({
      author: 'bot',
      authorBotId: ada.id,
      kind: 'message',
      content: 'Ready. @Bea can you check the copy?',
      mentions: [bea.id],
    });
    expect(chats.findForRun).toHaveBeenCalled();
    const posted = chats.insertLine.mock.calls[0]?.[0];
    for (const member of [ada.id, bea.id]) {
      expect(stream.publish).toHaveBeenCalledWith(member, {
        type: 'group_chat_line',
        groupChatId: chat.id,
        lineId: posted?.id,
      });
    }
  });
});
