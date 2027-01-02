import { systemClock } from '@oppenheimer/backend-core';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotCopyRegistry } from '../../bots/application/bot-copy.registry';
import { BotMapper } from '../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../bots/database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../../bots/database/bot-document-revision.orm-entity';
import { BotSkillMapper } from '../../bots/database/bot-skill.mapper';
import type { BotEntity } from '../../bots/domain/bot.entity';
import { SummarizeBotConversationCommand } from '../commands/summarize-bot-conversation/summarize-bot-conversation.command';
import { SummarizeBotConversationCommandHandler } from '../commands/summarize-bot-conversation/summarize-bot-conversation.command-handler';
import { BotConversationSummaryMapper } from '../database/bot-conversation-summary.mapper';
import { BotConversationSummaryOrmEntity } from '../database/bot-conversation-summary.orm-entity';
import { BotConversationSummaryRepository } from '../database/bot-conversation-summary.repository';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotMessageOrmEntity } from '../database/bot-message.orm-entity';
import { BotMessageRepository } from '../database/bot-message.repository';
import { BotTurnOrmEntity } from '../database/bot-turn.orm-entity';
import type { BotTurnRepository } from '../database/bot-turn.repository';
import { BotConversationSummaryEntity } from '../domain/memory/bot-conversation-summary.entity';
import type { SummarizableMessage } from '../domain/memory/bot-summary.policy';
import { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../domain/turns/bot-turn.entity';
import {
  botTurnRepository,
  chatState,
  insertBot,
  insertOrganization,
  insertUser,
  messageWrites,
  sentTurn,
} from './bot-rows.spec-support';
import {
  botCompletionResolverFake,
  botModelAccessResolverFake,
} from './bots-chat-collaborators.spec-support';

/**
 * Where a bot's conversation summary ends and the conversation read after it
 * begins, on a real Postgres. A summary covers through one message; what a
 * turn reads back and what the next fold weighs start just after it, and a
 * later fold moves the cutoff on. All three follow the order the chat is read
 * in, `(createdAt, position, id)`, on the stored microseconds, so a message
 * that shares its instant with the cutoff is never read as covered.
 *
 * Regression: the reads compared `createdAt` alone and the write refused a
 * cutoff that tied the stored one, so when a fold stopped inside one instant
 * (its cap reached among a turn's messages, all stored at the transaction's
 * time) the rest of that instant was in neither the summary nor any turn's
 * history again. What breaks it: a read or the write guard back on the time
 * alone, the time rounded to milliseconds, or a stale or replayed fold
 * moving the cutoff. The racing writes away from a tie are
 * `bots-chat.integration.spec.ts`'s; what a fold picks is the policy's spec.
 */
describe('bot summary boundary (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let turns: BotTurnRepository;
  let messages: BotMessageRepository;
  let summaries: BotConversationSummaryRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  /** One instant, and the next microsecond, which a JavaScript `Date` cannot tell apart. */
  const T = '2026-03-01T10:00:00.123000Z';
  const T_NEXT = '2026-03-01T10:00:00.123001Z';

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        BotTurnOrmEntity,
        BotMessageOrmEntity,
        BotConversationSummaryOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const outbox = new OutboxService(dataSource);
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      outbox,
    );
    turns = botTurnRepository(dataSource, outbox);
    messages = new BotMessageRepository(
      dataSource.getRepository(BotMessageOrmEntity),
      dataSource,
      new BotMessageMapper(),
      messageWrites,
      chatState,
    );
    summaries = new BotConversationSummaryRepository(
      dataSource.getRepository(BotConversationSummaryOrmEntity),
      outbox,
      new BotConversationSummaryMapper(),
    );
    organizationId = await insertOrganization(dataSource);
    userId = await insertUser(dataSource);
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  const create = (name: string) => insertBot(bots, { organizationId, userId, name });

  /** A turn of yours that is running, with its message stored. */
  async function running(bot: BotEntity, content: string): Promise<BotTurnEntity> {
    const { turn, message } = sentTurn(bot, userId, content);
    await turns.enqueue(turn, message, null);
    const claimed = (await turns.findForRun(turn.id)).unwrap();
    claimed.start(new Date());
    await turns.claim(claimed);
    return claimed;
  }

  /** The bot's answers in `turn`, positions 1 onwards. */
  async function answer(turn: BotTurnEntity, contents: readonly string[]): Promise<void> {
    for (const [index, content] of contents.entries()) {
      await messages.insert(
        BotMessageEntity.createNew({
          organizationId: turn.organizationId,
          botId: turn.botId,
          turnId: turn.id,
          role: 'assistant',
          content,
          steps: [],
          position: index + 1,
        }),
      );
    }
  }

  async function finish(turn: BotTurnEntity): Promise<void> {
    turn.end('completed', new Date());
    await turns.finish(turn, null);
  }

  /** Every message of `turn` stored at `at`, as one transaction's inserts are. */
  async function storedAt(turn: BotTurnEntity, at: string): Promise<void> {
    await dataSource.query(
      `UPDATE bot_message SET "createdAt" = $3::timestamptz WHERE "organizationId" = $1 AND "turnId" = $2`,
      [turn.organizationId, turn.id, at],
    );
  }

  /** The console chat as the summary reads it, oldest first: content to id. */
  async function chat(bot: BotEntity): Promise<SummarizableMessage[]> {
    return messages.findUncovered(organizationId, bot.id, null, 100);
  }

  const contents = (read: readonly { content: string }[]) => read.map((one) => one.content);

  function through(bot: BotEntity, cutoff: SummarizableMessage, content: string, version: number) {
    return BotConversationSummaryEntity.create({
      id: bot.id,
      props: {
        organizationId,
        botId: bot.id,
        content,
        coversThroughMessageId: cutoff.id,
        coversThroughCreatedAt: cutoff.createdAt,
        version,
      },
    });
  }

  /**
   * Two ended turns: one whose four messages share instant `T`, then one
   * whose two share the next microsecond. A turn queued now reads them back.
   */
  async function tiedConversation(bot: BotEntity) {
    const first = await running(bot, 'Plan the release');
    await answer(first, ['Step one', 'Step two', 'Step three']);
    await finish(first);
    await storedAt(first, T);
    const second = await running(bot, 'And the notes');
    await answer(second, ['Notes drafted']);
    await finish(second);
    await storedAt(second, T_NEXT);
    const read = await chat(bot);
    expect(contents(read)).toEqual([
      'Plan the release',
      'Step one',
      'Step two',
      'Step three',
      'And the notes',
      'Notes drafted',
    ]);
    const next = sentTurn(bot, userId, 'What is left?');
    await turns.enqueue(next.turn, next.message, null);
    return { read, next: next.turn };
  }

  it('reads every message that shares the cutoff’s instant after it, to the microsecond', async () => {
    const bot = await create('Tied');
    const { read, next } = await tiedConversation(bot);
    const history = (cutoff: SummarizableMessage) =>
      messages.findHistory(organizationId, bot.id, next.id, cutoff.id, 100);

    // Through "Step one": the rest of its instant is still to be read; the
    // queued turn's own message is the summary's to weigh, not its history.
    const after = await messages.findUncovered(organizationId, bot.id, read[1].id, 100);
    expect(contents(after)).toEqual([
      'Step two',
      'Step three',
      'And the notes',
      'Notes drafted',
      'What is left?',
    ]);
    expect(contents(await history(read[1]))).toEqual(contents(after).slice(0, -1));

    // Through the instant's last message: the next microsecond is after it.
    const later = await messages.findUncovered(organizationId, bot.id, read[3].id, 100);
    expect(contents(later)).toEqual(['And the notes', 'Notes drafted', 'What is left?']);
    expect(contents(await history(read[3]))).toEqual(['And the notes', 'Notes drafted']);
  });

  it('orders messages that share an instant and a position by id', async () => {
    const bot = await create('Same place');
    const turn = await running(bot, 'Two lines at once');
    await finish(turn);
    // Two answers at one place in one instant: only the id tells them apart.
    await answer(turn, ['Line A', 'Line B']);
    await dataSource.query(
      `UPDATE bot_message SET position = 1 WHERE "organizationId" = $1 AND "turnId" = $2 AND role = 'assistant'`,
      [organizationId, turn.id],
    );
    await dataSource.query(
      `UPDATE bot_message SET "createdAt" = $3::timestamptz WHERE "organizationId" = $1 AND "turnId" = $2`,
      [organizationId, turn.id, T],
    );
    const read = await chat(bot);
    const [low, high] = read.filter((one) => one.content.startsWith('Line')).map((one) => one.id);
    expect(low < high).toBe(true);
    const after = await messages.findUncovered(organizationId, bot.id, low, 100);
    expect(after.map((one) => one.id)).toEqual([high]);
    expect(await messages.findUncovered(organizationId, bot.id, high, 100)).toEqual([]);
    // A history cut to one message keeps the later of the two, the one the summary reaches last.
    const next = sentTurn(bot, userId, 'Which line?');
    await turns.enqueue(next.turn, next.message, null);
    const newest = await messages.findHistory(organizationId, bot.id, next.turn.id, null, 1);
    expect(newest.map((one) => one.id)).toEqual([high]);
  });

  it('moves the cutoff on inside one instant, never back, and lets one of two racing folds win', async () => {
    const bot = await create('Forward in an instant');
    const { read } = await tiedConversation(bot);
    expect(await summaries.save(through(bot, read[1], 'Through step one', 0))).toBe(true);

    // On to "Step two", which shares the stored cutoff's instant.
    const loaded = (await summaries.findForBot(organizationId, bot.id)).unwrap();
    loaded.revise('Through step two', read[2]);
    expect(await summaries.save(loaded)).toBe(true);
    // Back to "Step one" at the current version, or to the cutoff it has: refused.
    expect(await summaries.save(through(bot, read[1], 'Back', 2))).toBe(false);
    expect(await summaries.save(through(bot, read[2], 'Again', 2))).toBe(false);
    // A replay of the fold that wrote version 2, read at version 1: refused.
    expect(await summaries.save(through(bot, read[3], 'Stale', 1))).toBe(false);

    // Two folds read at version 2, each through a later message of the instant.
    const a = (await summaries.findForBot(organizationId, bot.id)).unwrap();
    const b = (await summaries.findForBot(organizationId, bot.id)).unwrap();
    a.revise('Through step three', read[3]);
    b.revise('Through the notes', read[5]);
    const outcomes = await Promise.all([summaries.save(a), summaries.save(b)]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const winner = outcomes[0] ? a : b;
    expect((await summaries.findForBot(organizationId, bot.id)).unwrap()).toMatchObject({
      content: winner.content,
      coversThroughMessageId: winner.coversThroughMessageId,
      versionAtLoad: 3,
    });
  });

  it('reads a steer where it was placed, after a cutoff that shares its instant', async () => {
    const bot = await create('Steered');
    const { read } = await tiedConversation(bot);
    expect(await summaries.save(through(bot, read[2], 'Through step two', 0))).toBe(true);
    const turn = await running(bot, 'Ship it');
    const steer = sentTurn(bot, userId, 'Wait for the tests', { steer: true });
    await turns.enqueue(steer.turn, steer.message, null);
    expect(await turns.takeSteers(turn, () => true)).toHaveLength(1);
    // Placed in the cutoff's instant, behind the turn's own message.
    await messages.placeSteer(turn, { messageId: steer.message.id, position: 9 }, new Date(T));

    const after = await messages.findUncovered(organizationId, bot.id, read[2].id, 100);
    expect(contents(after)).toEqual([
      'Step three',
      'Wait for the tests',
      'And the notes',
      'Notes drafted',
      'What is left?',
      'Ship it',
    ]);
  });

  it('reads nothing past a cutoff that is gone, and stores no summary through one', async () => {
    const bot = await create('Gone');
    const { read, next } = await tiedConversation(bot);
    expect(await summaries.save(through(bot, read[1], 'Through step one', 0))).toBe(true);
    await dataSource.query(`DELETE FROM bot_message WHERE "organizationId" = $1 AND id = $2`, [
      organizationId,
      read[1].id,
    ]);
    // The summary goes with its cutoff (`FK_bot_conversation_summary_message`).
    expect((await summaries.findForBot(organizationId, bot.id)).isNone()).toBe(true);
    // A reader still holding it reads nothing past it, rather than guess where it was.
    expect(await messages.findUncovered(organizationId, bot.id, read[1].id, 100)).toEqual([]);
    expect(await messages.findHistory(organizationId, bot.id, next.id, read[1].id, 100)).toEqual(
      [],
    );
    // A fold through it stores nothing, first or revised.
    expect(await summaries.save(through(bot, read[1], 'Through a ghost', 0))).toBe(false);
    expect((await summaries.findForBot(organizationId, bot.id)).isNone()).toBe(true);
  });

  it('folds every message of an instant a fold’s cap splits exactly once, replays included', async () => {
    const bot = await create('Long answer');
    // One turn of four answers of about 8,000 tokens each, all in one instant:
    // past the trigger, and more than one fold's cap holds.
    const turn = await running(bot, 'Write the whole guide');
    const parts = ['[part 1]', '[part 2]', '[part 3]', '[part 4]', '[part 5]', '[part 6]'];
    await answer(
      turn,
      parts.map((part) => `${part} ${'x'.repeat(32_000)}`),
    );
    await finish(turn);
    await storedAt(turn, T);

    const requests: string[] = [];
    const completions = botCompletionResolverFake({
      complete: async (request: { message: string }) => {
        requests.push(request.message);
        return `Summary ${requests.length}`;
      },
    });
    const access = botModelAccessResolverFake({
      ownModel: async () => ({ provider: 'glm', model: 'glm-5.3', apiKey: 'key' }),
    });
    const handler = new SummarizeBotConversationCommandHandler(
      summaries,
      messages,
      completions,
      access,
      systemClock,
    );
    const fold = () =>
      handler.execute(new SummarizeBotConversationCommand({ organizationId, botId: bot.id }));

    // Each fold runs twice, as a redelivered job would.
    for (let round = 0; round < 3; round++) {
      await fold();
      await fold();
    }

    const folded = parts.map((part) => requests.filter((request) => request.includes(part)).length);
    expect(folded).toEqual([1, 1, 1, 1, 1, 1]);
    // The last fold covered the instant through its last message.
    const read = await chat(bot);
    const stored = (await summaries.findForBot(organizationId, bot.id)).unwrap();
    expect(stored.coversThroughMessageId).toBe(read.at(-1)?.id);
    expect(
      await messages.findUncovered(organizationId, bot.id, read.at(-1)?.id ?? null, 100),
    ).toEqual([]);
  });
});
