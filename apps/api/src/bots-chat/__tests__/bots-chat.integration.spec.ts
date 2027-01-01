import { randomUUID } from 'node:crypto';
import type { BotEngineEvent } from '@oppenheimer/backend-agents';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type AutomationId,
  type BotId,
  botFormSpecSchema,
  type OrganizationId,
  type PlanTaskEventKind,
  type ProjectId,
  type SessionId,
  type UserId,
} from '@oppenheimer/shared';
import { None } from 'oxide.ts';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { planOf, sentStatements } from '../../__tests__/sent-statements.spec-support';
import { sessionsWaitingForALock } from '../../__tests__/uncommitted-write.spec-support';
import { chatgptCredentialResolverFake } from '../../bots/__tests__/bots-collaborators.spec-support';
import {
  personMemoryRepositoryFake,
  providerKeySealerFake,
  turnCredentialsFake,
} from '../../bots/__tests__/bots-ports.spec-support';
import { BotCopyRegistry } from '../../bots/application/bot-copy.registry';
import { TurnCredentialsResolver } from '../../bots/application/model-access/turn-credentials.resolver';
import { BotMapper } from '../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../bots/database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../../bots/database/bot-document.orm-entity';
import { BotDocumentRepository } from '../../bots/database/bot-document.repository';
import { BotDocumentRevisionOrmEntity } from '../../bots/database/bot-document-revision.orm-entity';
import { BotMemoryFactMapper } from '../../bots/database/bot-memory-fact.mapper';
import { BotMemoryFactOrmEntity } from '../../bots/database/bot-memory-fact.orm-entity';
import { BotMemoryFactRepository } from '../../bots/database/bot-memory-fact.repository';
import { BotSkillMapper } from '../../bots/database/bot-skill.mapper';
import { BotSkillOrmEntity } from '../../bots/database/bot-skill.orm-entity';
import { BotSkillRepository } from '../../bots/database/bot-skill.repository';
import { ModelProviderCredentialMapper } from '../../bots/database/model-provider-credential.mapper';
import { ModelProviderCredentialOrmEntity } from '../../bots/database/model-provider-credential.orm-entity';
import { ModelProviderCredentialRepository } from '../../bots/database/model-provider-credential.repository';
import { BotEntity } from '../../bots/domain/bot.entity';
import { userActor } from '../../bots/domain/bot.types';
import { BotMemoryFactEntity } from '../../bots/domain/memory/bot-memory-fact.entity';
import { ModelProviderCredentialEntity } from '../../bots/domain/model-access/model-provider-credential.entity';
import { BotSkillEntity } from '../../bots/domain/skills/bot-skill.entity';
import { flagEvaluatorFake } from '../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { BotApprovalStartedPolicy } from '../application/approvals/bot-approval-started.policy';
import { BotChannelWakeResolver } from '../application/channels/bot-channel-wake.resolver';
import { BotAttachmentStorePolicy } from '../application/messages/bot-attachment-store.policy';
import { BotOpeningMediaResolver } from '../application/messages/bot-opening-media.resolver';
import { BotModelAccessResolver } from '../application/turns/bot-model-access.resolver';
import { BotTurnChannelPolicy } from '../application/turns/bot-turn-channel.policy';
import { BotTurnContextResolver } from '../application/turns/bot-turn-context.resolver';
import { BotTurnHoldPolicy } from '../application/turns/bot-turn-hold.policy';
import { BotTurnOpeningResolver } from '../application/turns/bot-turn-opening.resolver';
import { BotTurnStoreResolver } from '../application/turns/bot-turn-store.resolver';
import { failureKindOf, TurnTranscript } from '../application/turns/turn-transcript.policy';
import { TurnWriteFactory } from '../application/turns/turn-write.factory';
import { WakeOnTelegramCommand } from '../commands/wake-on-telegram/wake-on-telegram.command';
import { WakeOnTelegramCommandHandler } from '../commands/wake-on-telegram/wake-on-telegram.command-handler';
import { BotApprovalMapper } from '../database/bot-approval.mapper';
import { BotApprovalOrmEntity } from '../database/bot-approval.orm-entity';
import { BotApprovalRepository } from '../database/bot-approval.repository';
import { BotAttachmentMapper } from '../database/bot-attachment.mapper';
import { BotAttachmentOrmEntity } from '../database/bot-attachment.orm-entity';
import { BotAttachmentRepository } from '../database/bot-attachment.repository';
import { BotConversationRepository } from '../database/bot-conversation.repository';
import { BotConversationSummaryMapper } from '../database/bot-conversation-summary.mapper';
import { BotConversationSummaryOrmEntity } from '../database/bot-conversation-summary.orm-entity';
import { BotConversationSummaryRepository } from '../database/bot-conversation-summary.repository';
import { BotFormMapper } from '../database/bot-form.mapper';
import { BotFormOrmEntity } from '../database/bot-form.orm-entity';
import { BotFormRepository } from '../database/bot-form.repository';
import { BotGoalMapper } from '../database/bot-goal.mapper';
import { BotGoalOrmEntity } from '../database/bot-goal.orm-entity';
import { BotGoalRepository } from '../database/bot-goal.repository';
import { BotLoopMapper } from '../database/bot-loop.mapper';
import { BotLoopOrmEntity } from '../database/bot-loop.orm-entity';
import { BotLoopRepository } from '../database/bot-loop.repository';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotMessageOrmEntity } from '../database/bot-message.orm-entity';
import { BotMessageRepository, isDataException } from '../database/bot-message.repository';
import { TurnGoneError } from '../database/bot-message.repository.port';
import { BotModelCallOrmEntity } from '../database/bot-model-call.orm-entity';
import { BotQuestionMapper } from '../database/bot-question.mapper';
import { BotQuestionOrmEntity } from '../database/bot-question.orm-entity';
import { BotQuestionRepository } from '../database/bot-question.repository';
import { BotToolPermissionMapper } from '../database/bot-tool-permission.mapper';
import { BotTurnMapper } from '../database/bot-turn.mapper';
import { BotTurnOrmEntity } from '../database/bot-turn.orm-entity';
import { BotTurnRepository } from '../database/bot-turn.repository';
import { BotUsageRepository } from '../database/bot-usage.repository';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { stoppedLine } from '../domain/approvals/bot-approval.policy';
import { NO_PERMISSIONS } from '../domain/approvals/bot-tool-permission.policy';
import { telegramSourceKey, telegramTurn } from '../domain/channels/bot-telegram-turn.policy';
import { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import {
  goalContinuationTurn,
  goalEndLine,
  goalPauseLine,
  mayActOnGoal,
} from '../domain/follow-ups/bot-goal.policy';
import { BotLoopEntity } from '../domain/follow-ups/bot-loop.entity';
import { loopEndLine, loopRunTurn } from '../domain/follow-ups/bot-loop-message.factory';
import {
  routineActivityLine,
  routinePrefix,
  routineSourceKey,
  routineTurn,
} from '../domain/follow-ups/bot-routine.policy';
import { BotConversationSummaryEntity } from '../domain/memory/bot-conversation-summary.entity';
import { planSummary, type SummarizableMessage } from '../domain/memory/bot-summary.policy';
import { BotAttachmentEntity } from '../domain/messages/bot-attachment.entity';
import { botApprovalListCursor } from '../domain/messages/bot-list-cursor.policy';
import { BotMessageEntity } from '../domain/messages/bot-message.entity';
import { BotFormEntity } from '../domain/questions/bot-form.entity';
import { BotQuestionEntity } from '../domain/questions/bot-question.entity';
import { takesSteer } from '../domain/turns/bot-steer.policy';
import { BotTurnEntity } from '../domain/turns/bot-turn.entity';
import { BotSubscriptionMapper } from '../modules/work/database/bot-subscription.mapper';
import { BotSubscriptionOrmEntity } from '../modules/work/database/bot-subscription.orm-entity';
import { BotSubscriptionRepository } from '../modules/work/database/bot-subscription.repository';
import { BotSubscriptionEntity } from '../modules/work/domain/subscriptions/bot-subscription.entity';
import {
  BOT_SUBSCRIPTION_WAKE_LIMIT,
  BOT_SUBSCRIPTIONS_PER_BOT,
  type SessionWake,
  sessionWakeTurn,
} from '../modules/work/domain/subscriptions/bot-subscription.policy';
import { OutboxBotStallChecksAdapter } from '../modules/work/infrastructure/outbox-bot-stall-checks.adapter';
import { FindBotTurnQuery } from '../queries/find-bot-turn/find-bot-turn.query';
import { FindBotTurnQueryHandler } from '../queries/find-bot-turn/find-bot-turn.query-handler';
import {
  botAttachmentFilesFake,
  botHostConversationRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
  ownerHostsFake,
} from './bot-chat-ports.spec-support';
import {
  botConversationRepository,
  botTurnRepository,
  chatState,
  insertBot,
  insertUser,
  insertOrganization as insertWorkspace,
  memoryClears,
  messageWrites,
  sentTurn,
} from './bot-rows.spec-support';
import { botToolboxOver } from './bot-toolbox.spec-support';
import {
  botApprovalRequestFactoryFake,
  botAutoReviewerFactoryFake,
  botHeldReplyResolverFake,
  botOwnerPermissionsResolverFake,
  botOwnerScopeResolverFake,
  botPermissionsResolverFake,
  botRuleReviewerFactoryFake,
  botSubagentRunnerFactoryFake,
  botVoiceReplyResolverFake,
} from './bots-chat-collaborators.spec-support';

/**
 * A bot's chat against a real Postgres: one running turn per bot and the next
 * staged when it ends, a send racing the end of a turn, the failure a turn's
 * column holds, the stored conversation and history, Stop's conditional writes,
 * the cascade from the bot, and a turn's context read in its own workspace
 * only; Needs input cards: one waiting per bot, decided once however many
 * decide at once, the event that opens a decision's turn, the workspace's cards
 * across bots and the event each move stages, and the cascade; a conversation's
 * summary: one write of two racing ones wins, the cutoff never moves back,
 * and a turn's history and the summarizer's read start after it to the
 * microsecond; a bot's subscriptions to sessions: one per bot and session,
 * a wake recorded once of two racing ones, gone with the bot, outliving a
 * cleared chat, and one turn per wake however often it is delivered; a
 * steer: taken by the running turn once, moved into it, never with images,
 * and left queued when Stop got it first; the owner's Telegram messages:
 * one turn per message in the conversation its /new starts, /new and /stop
 * acting on that conversation alone, a disconnect keeping the history, and
 * one reply job per Telegram turn's end. The schema is the migrations'.
 */
describe('bots chat (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let documents: BotDocumentRepository;
  let memory: BotMemoryFactRepository;
  let skills: BotSkillRepository;
  let credentials: ModelProviderCredentialRepository;
  let turns: BotTurnRepository;
  let messages: BotMessageRepository;
  let approvals: BotApprovalRepository;
  let questions: BotQuestionRepository;
  let forms: BotFormRepository;
  let summaries: BotConversationSummaryRepository;
  let attachments: BotAttachmentRepository;
  let subscriptions: BotSubscriptionRepository;
  let goals: BotGoalRepository;
  let loops: BotLoopRepository;
  let usage: BotUsageRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  const scopeOf = (organization: OrganizationId): AccessScope => ({
    userId,
    organizationId: organization,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });
  const scope = () => scopeOf(organizationId);

  beforeAll(async () => {
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        BotMemoryFactOrmEntity,
        BotSkillOrmEntity,
        ModelProviderCredentialOrmEntity,
        BotTurnOrmEntity,
        BotMessageOrmEntity,
        BotApprovalOrmEntity,
        BotQuestionOrmEntity,
        BotFormOrmEntity,
        BotConversationSummaryOrmEntity,
        BotAttachmentOrmEntity,
        BotSubscriptionOrmEntity,
        BotGoalOrmEntity,
        BotLoopOrmEntity,
        BotModelCallOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const documentMapper = new BotDocumentMapper();
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      documentMapper,
      new BotSkillMapper(),
      new BotCopyRegistry(),
      new OutboxService(dataSource),
    );
    documents = new BotDocumentRepository(
      dataSource.getRepository(BotDocumentOrmEntity),
      dataSource.getRepository(BotDocumentRevisionOrmEntity),
      new OutboxService(dataSource),
      documentMapper,
    );
    memory = new BotMemoryFactRepository(
      dataSource.getRepository(BotMemoryFactOrmEntity),
      dataSource,
      new BotMemoryFactMapper(),
      memoryClears(),
    );
    skills = new BotSkillRepository(
      dataSource.getRepository(BotSkillOrmEntity),
      dataSource,
      new BotSkillMapper(),
    );
    credentials = new ModelProviderCredentialRepository(
      dataSource.getRepository(ModelProviderCredentialOrmEntity),
      new ModelProviderCredentialMapper(),
    );
    turns = botTurnRepository(dataSource, new OutboxService(dataSource));
    messages = new BotMessageRepository(
      dataSource.getRepository(BotMessageOrmEntity),
      dataSource,
      new BotMessageMapper(),
      messageWrites,
      chatState,
    );
    approvals = new BotApprovalRepository(
      dataSource.getRepository(BotApprovalOrmEntity),
      new BotApprovalMapper(),
      new OutboxService(dataSource),
      new BotTurnMapper(),
      messageWrites,
      new BotToolPermissionMapper(),
    );
    questions = new BotQuestionRepository(
      dataSource.getRepository(BotQuestionOrmEntity),
      new BotQuestionMapper(),
      new OutboxService(dataSource),
      new BotTurnMapper(),
      messageWrites,
    );
    forms = new BotFormRepository(
      dataSource.getRepository(BotFormOrmEntity),
      new BotFormMapper(),
      new OutboxService(dataSource),
      new BotTurnMapper(),
      messageWrites,
    );
    summaries = new BotConversationSummaryRepository(
      dataSource.getRepository(BotConversationSummaryOrmEntity),
      new OutboxService(dataSource),
      new BotConversationSummaryMapper(),
    );
    attachments = new BotAttachmentRepository(
      dataSource.getRepository(BotAttachmentOrmEntity),
      new BotAttachmentMapper(),
    );
    subscriptions = new BotSubscriptionRepository(
      dataSource.getRepository(BotSubscriptionOrmEntity),
      new BotSubscriptionMapper(),
    );
    goals = new BotGoalRepository(
      dataSource.getRepository(BotGoalOrmEntity),
      dataSource,
      new BotGoalMapper(),
      messageWrites,
    );
    usage = new BotUsageRepository(dataSource.getRepository(BotModelCallOrmEntity));
    loops = new BotLoopRepository(
      dataSource.getRepository(BotLoopOrmEntity),
      new OutboxService(dataSource),
      new BotLoopMapper(),
      messageWrites,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await insertOrganization();
    userId = await insertUser(dataSource);
  });

  const insertOrganization = () => insertWorkspace(dataSource);

  const create = (
    name: string,
    options: { organization?: OrganizationId } = {},
  ): Promise<BotEntity> =>
    insertBot(bots, {
      organizationId: options.organization ?? organizationId,
      userId,
      name,
      soul: `You are ${name}.`,
    });

  function credential(key: string, organization = organizationId) {
    return ModelProviderCredentialEntity.createNew({
      organizationId: organization,
      provider: 'glm',
      sealedKey: Buffer.from(`sealed:${key}`),
      keyHint: key.slice(-4),
      updatedByUserId: userId,
    });
  }

  const sent = (bot: BotEntity, content: string, options: { steer?: boolean } = {}) =>
    sentTurn(bot, userId, content, options);

  async function stagedTurns(): Promise<string[]> {
    const rows: { payload: { turnId: string } }[] = await dataSource.query(
      `SELECT payload FROM outbox_message WHERE topic IN ('bot-turns', 'bot-background-turns') ORDER BY "createdAt", id`,
    );
    return rows.map((row) => row.payload.turnId);
  }

  it('runs one turn per bot: the first is staged, the next waits and is staged when it ends', async () => {
    await dataSource.query(`DELETE FROM outbox_message`);
    const bot = await create('Glm Bot');
    const first = sent(bot, 'One');
    const second = sent(bot, 'Two');
    expect(await turns.enqueue(first.turn, first.message, null)).toBe('staged');
    expect(await turns.enqueue(second.turn, second.message, null)).toBe('waiting');
    expect(await stagedTurns()).toEqual([first.turn.id]);

    const claimed = (await turns.findForRun(first.turn.id)).unwrap();
    claimed.start(new Date());
    expect(await turns.claim(claimed)).toBe('claimed');
    // The second cannot start while the first runs, whatever claims it.
    const early = (await turns.findForRun(second.turn.id)).unwrap();
    early.start(new Date());
    expect(await turns.claim(early)).toBe('busy');

    claimed.end('completed', new Date(), { inputTokens: 5, outputTokens: 1 });
    expect(await turns.finish(claimed, null)).toBe(true);
    expect(await stagedTurns()).toEqual([first.turn.id, second.turn.id]);
    // A second write of the same ending loses: it was conditioned on running.
    const stale = BotTurnEntity.create({
      id: claimed.id,
      props: { ...claimed.getProps(), status: 'running' },
    });
    stale.end('failed', new Date());
    expect(await turns.finish(stale, null)).toBe(false);
  });

  /**
   * The sidebar's working bots: a bot reads as working from the turn it is
   * sent to the end of its last, through a running turn and one queued behind
   * it, and each queue and each end stages the event that tells the consoles
   * to read it again. Without the event the name would shimmer on after the
   * turn ends; without the read, another workspace's turns would show.
   */
  it('reads a bot as working while a turn of its is queued or running, staging an event at each queue and end', async () => {
    await dataSource.query(`DELETE FROM outbox_message`);
    const bot = await create('Busy Bot');
    const turnEvents = async (): Promise<string[]> => {
      const rows: { aggregateId: string }[] = await dataSource.query(
        `SELECT "aggregateId" FROM outbox_message WHERE "eventName" = 'BotTurnChangedDomainEvent'
          ORDER BY "createdAt", id`,
      );
      return rows.map((row) => row.aggregateId);
    };
    expect(await turns.findWorkingBotIds(scope())).toEqual([]);

    const first = sent(bot, 'One');
    const second = sent(bot, 'Two');
    await turns.enqueue(first.turn, first.message, null);
    await turns.enqueue(second.turn, second.message, null);
    expect(await turns.findWorkingBotIds(scope())).toEqual([bot.id]);
    expect(await turns.findWorkingBotIds(scopeOf(newId()))).toEqual([]);
    expect(await turnEvents()).toEqual([first.turn.id, second.turn.id]);
    expect(first.turn.domainEvents).toEqual([]);

    const running = (await turns.findForRun(first.turn.id)).unwrap();
    running.start(new Date());
    await turns.claim(running);
    running.end('completed', new Date());
    await turns.finish(running, null);
    // The second is still queued: the bot works on.
    expect(await turns.findWorkingBotIds(scope())).toEqual([bot.id]);

    const last = (await turns.findForRun(second.turn.id)).unwrap();
    last.end('cancelled', new Date());
    await turns.finish(last, null);
    expect(await turns.findWorkingBotIds(scope())).toEqual([]);
    expect(await turnEvents()).toEqual([
      first.turn.id,
      second.turn.id,
      first.turn.id,
      second.turn.id,
    ]);
  });

  /**
   * What the sidebar reads beyond working, as a session's group: a bot is
   * unread from its first message until its chat is read (`acknowledgedAt`),
   * and waits on you for a failed turn until the chat is read or a later turn
   * ends, and for a card of questions while it is pending. Without them a
   * reply read on one device would stay blue on another, and a failure would
   * say nothing outside its chat.
   */
  it('reads a bot unread until its chat is read, and a failed turn or a pending card as waiting on you', async () => {
    const bot = await create('Watched Bot');
    const unread = async () => (await bots.findOneById(scope(), bot.id)).unwrap().hasUnreadMessage;
    expect(await unread()).toBe(false);

    const first = sent(bot, 'Deploy it');
    await turns.enqueue(first.turn, first.message, null);
    // Your own message is never unread; the bot's reply is.
    expect(await unread()).toBe(false);
    await messages.insert(
      BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId: first.turn.id,
        role: 'assistant',
        content: 'Deploying.',
        steps: [],
        position: 1,
      }),
    );
    expect(await unread()).toBe(true);

    const failing = (await turns.findForRun(first.turn.id)).unwrap();
    failing.start(new Date());
    await turns.claim(failing);
    failing.end('failed', new Date(), { error: 'The provider refused the key' });
    await turns.finish(failing, null);
    expect(await turns.findBotIdsWithUnreadFailure(scope())).toContain(bot.id);
    expect(await turns.findBotIdsWithUnreadFailure(scopeOf(newId()))).toEqual([]);

    expect(await bots.acknowledge(scope(), bot.id)).toBe(true);
    expect(await unread()).toBe(false);
    expect(await turns.findBotIdsWithUnreadFailure(scope())).not.toContain(bot.id);
    expect(await bots.acknowledge(scopeOf(newId()), bot.id)).toBe(false);

    // A failure after the read waits again, until a later turn ends well.
    const second = sent(bot, 'Again');
    await turns.enqueue(second.turn, second.message, null);
    const again = (await turns.findForRun(second.turn.id)).unwrap();
    again.end('failed', new Date(), { error: 'Still refused' });
    await turns.finish(again, null);
    expect(await turns.findBotIdsWithUnreadFailure(scope())).toContain(bot.id);
    const third = sent(bot, 'Once more');
    await turns.enqueue(third.turn, third.message, null);
    const stopped = (await turns.findForRun(third.turn.id)).unwrap();
    stopped.end('cancelled', new Date());
    await turns.finish(stopped, null);
    expect(await turns.findBotIdsWithUnreadFailure(scope())).not.toContain(bot.id);

    const card = await questioned(bot);
    expect(await questions.findPendingBotIds(scope())).not.toContain(bot.id);
    expect(await questions.insertPending(card)).toBe('inserted');
    expect(await questions.findPendingBotIds(scope())).toContain(bot.id);
    expect(await questions.findPendingBotIds(scopeOf(newId()))).toEqual([]);
  });

  it("queues a routine's run once, however often it is dispatched, and finds it live by its routine", async () => {
    await dataSource.query(`DELETE FROM outbox_message`);
    const bot = await create('Routine Bot');
    const firing = {
      automationId: testId<AutomationId>('6a1c4f9e-0000-4000-8000-000000000001'),
      runId: '6a1c4f9e-0000-4000-8000-000000000002',
      name: 'Morning PR digest',
      instructions: 'List the open pull requests.',
    };
    const props = {
      organizationId: bot.organizationId,
      botId: bot.id,
      requestedByUserId: userId,
      provider: 'glm' as const,
      model: 'glm-5.3',
      effort: null,
    };
    const first = routineTurn(props, firing);
    const again = routineTurn(props, firing);
    const busy = routinePrefix(firing.automationId);
    expect(await turns.enqueueOnce(first.turn, first.opening, null, busy)).toEqual({
      outcome: 'staged',
      turnId: first.turn.id,
    });
    // The same run dispatched again (a retried job) finds the turn it queued,
    // rather than reading its own turn as the routine being busy.
    expect(await turns.enqueueOnce(again.turn, again.opening, null, busy)).toEqual({
      outcome: 'existing',
      turnId: first.turn.id,
    });
    // The routine's next run, while that turn is live, queues nothing.
    const next = routineTurn(props, { ...firing, runId: '6a1c4f9e-0000-4000-8000-000000000003' });
    expect(await turns.enqueueOnce(next.turn, next.opening, null, busy)).toEqual({
      outcome: 'busy',
      turnId: next.turn.id,
    });
    // Another routine of the bot is not held by it; it waits its turn in the queue.
    const other = routineTurn(props, {
      ...firing,
      automationId: testId('6a1c4f9e-0000-4000-8000-000000000004'),
    });
    expect(
      await turns.enqueueOnce(
        other.turn,
        other.opening,
        null,
        routinePrefix(testId('6a1c4f9e-0000-4000-8000-000000000004')),
      ),
    ).toEqual({ outcome: 'waiting', turnId: other.turn.id });
    expect(await stagedTurns()).toEqual([first.turn.id]);

    const stored = (await turns.findForRun(first.turn.id)).unwrap();
    expect(stored).toMatchObject({
      origin: 'routine',
      sourceKey: routineSourceKey(firing.automationId, firing.runId),
    });
    const [opening] = await dataSource.query(
      `SELECT role, event FROM bot_message WHERE "turnId" = $1`,
      [first.turn.id],
    );
    expect(opening).toEqual({
      role: 'event',
      event: {
        kind: 'routine',
        activity: 'ran',
        automationId: firing.automationId,
        runId: firing.runId,
        name: firing.name,
        reason: null,
      },
    });
  });

  it('never strands a message sent while the running turn ends: it is staged by one or the other', async () => {
    // The two transactions serialize on the bot's row. Without that, the send
    // can count the ending turn as active while the end looks for a queued
    // turn the send has not committed, and neither stages the new one.
    for (let round = 0; round < 25; round++) {
      const bot = await create(`Race ${round}`);
      const first = sent(bot, 'One');
      await turns.enqueue(first.turn, first.message, null);
      const running = (await turns.findForRun(first.turn.id)).unwrap();
      running.start(new Date());
      await turns.claim(running);
      running.end('completed', new Date());
      const next = sent(bot, 'Two');
      const [finished] = await Promise.all([
        turns.finish(running, null),
        turns.enqueue(next.turn, next.message, null),
      ]);
      expect(finished).toBe(true);
      expect(await stagedTurns()).toContain(next.turn.id);
    }
  });

  // What breaks this: the turn's job taking a claim whose answer was lost for its
  // own, and then ending it as the queued turn it read, which no row matches.
  it.each(['claim', 'finish'] as const)(
    'ends a turn whose %s landed and lost its answer',
    async (lost) => {
      const bot = await create('Cut off');
      const { turn, message } = sent(bot, 'One');
      await turns.enqueue(turn, message, null);
      const stored = async () => (await turns.findForRun(turn.id)).unwrap();
      const claim = vi.fn((given: BotTurnEntity) => turns.claim(given));
      const finish = vi.fn((given: BotTurnEntity, id: string | null) => turns.finish(given, id));
      // It lands on another reading of the turn: a write that throws tells its own nothing.
      const cut = new Error('Connection terminated unexpectedly');
      if (lost === 'claim') {
        claim.mockImplementationOnce(async (given) => {
          const same = await stored();
          same.start(given.startedAt as Date);
          await turns.claim(same);
          throw cut;
        });
      } else {
        finish.mockImplementationOnce(async (given, id) => {
          const same = await stored();
          same.end('completed', given.endedAt as Date);
          await turns.finish(same, id);
          throw cut;
        });
      }
      const store = new BotTurnStoreResolver(
        botTurnRepositoryFake({ findForRun: (id) => turns.findForRun(id), claim, finish }),
      );

      const running = (await store.find(turn.id)).unwrap();
      running.start(new Date());
      expect(await store.claim(running)).toBe('claimed');
      running.end('completed', new Date());
      expect(await store.finish(running, 'correlation')).toBe(true);
      expect((await stored()).status).toBe('completed');
    },
  );

  it('stores the end of a turn whose engine failed with more words than the column holds', async () => {
    const bot = await create('Verbose');
    const { turn, message } = sent(bot, 'One');
    await turns.enqueue(turn, message, null);
    const running = (await turns.findForRun(turn.id)).unwrap();
    running.start(new Date());
    await turns.claim(running);
    running.end('failed', new Date(), { error: 'e'.repeat(2_001), failure: 'usage_limit' });
    expect(await turns.finish(running, null)).toBe(true);
    // The kind passes CHK_bot_turn_failure and comes back: the chat reads it.
    expect((await turns.findForRun(turn.id)).unwrap()).toMatchObject({
      status: 'failed',
      failure: 'usage_limit',
    });
  });

  // What breaks this: a column the finish leaves out of its UPDATE, a CHECK
  // that refuses a real window, or the plan's reset read back as a string.
  it('keeps the context and the plan limits a turn ended with', async () => {
    const bot = await create('Metered');
    const { turn, message } = sent(bot, 'One');
    await turns.enqueue(turn, message, null);
    const running = (await turns.findForRun(turn.id)).unwrap();
    running.start(new Date());
    await turns.claim(running);
    const fiveHour = { usedPercent: 20.5, resetsAt: new Date('2026-10-26T14:00:00.000Z') };
    running.end('completed', new Date(), {
      inputTokens: 900,
      outputTokens: 40,
      context: { tokens: 41_000, window: 1_000_000 },
      planLimits: { fiveHour, sevenDay: { usedPercent: 3, resetsAt: null } },
    });
    expect(await turns.finish(running, null)).toBe(true);
    const stored = (await turns.findForRun(turn.id)).unwrap();
    expect(stored.context).toEqual({ tokens: 41_000, window: 1_000_000 });
    expect(stored.planLimits).toEqual({ fiveHour, sevenDay: { usedPercent: 3, resetsAt: null } });
    // The next turn is told how full the context was; another bot reads none of it.
    expect((await turns.findLastContext(bot.organizationId, bot.id)).unwrap()).toEqual({
      tokens: 41_000,
      window: 1_000_000,
    });
    const other = await create('Unmetered');
    expect((await turns.findLastContext(other.organizationId, other.id)).isNone()).toBe(true);
    // Asked before every turn: one row, not every turn the bot ever had.
    const [read] = await sentStatements(() => turns.findLastContext(bot.organizationId, bot.id));
    expect(read?.sql).toMatch(/LIMIT 1$/);
  });

  // What breaks this: a wake's stored UTC read as where the person is, another
  // person's zone, or a zone they moved to after the turn that asks.
  it('reads the zone of the last message a person sent any of their bots with one', async () => {
    const bot = await create('Console Bot');
    const other = await create('Phone Bot');
    const queue = async (props: Partial<Parameters<typeof BotTurnEntity.queue>[0]>, at: string) => {
      const turn = BotTurnEntity.queue({
        organizationId: bot.organizationId,
        botId: bot.id,
        requestedByUserId: userId,
        provider: 'glm',
        model: 'glm-5.3',
        effort: null,
        ...props,
      });
      const message = BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: turn.botId,
        turnId: turn.id,
        role: 'user',
        content: 'Hi',
        steps: [],
        position: 0,
      });
      await turns.enqueue(turn, message, null);
      await dataSource.query(`UPDATE bot_turn SET "createdAt" = $2 WHERE id = $1`, [turn.id, at]);
    };
    await queue({ timeZone: 'Europe/Madrid' }, '2126-01-01T10:00:00Z');
    await queue({ botId: other.id }, '2126-01-01T11:00:00Z');
    await queue({ timeZone: 'UTC', origin: 'check_back' }, '2126-01-01T12:00:00Z');
    await queue({ timeZone: 'Asia/Tokyo' }, '2126-01-02T10:00:00Z');

    const zone = async (until: string, who = userId) => {
      const found = await turns.findLastTimeZone(bot.organizationId, who, new Date(until));
      return found.isSome() ? found.unwrap() : null;
    };
    expect(await zone('2126-01-01T13:00:00Z')).toBe('Europe/Madrid');
    expect(await zone('2126-01-03T00:00:00Z')).toBe('Asia/Tokyo');
    expect(await zone('2126-01-03T00:00:00Z', newId())).toBeNull();
  });

  // What breaks this: a heartbeat that reads its own turns, another routine's
  // or a loop's as activity (so it never idles), misses another bot's ask (so
  // it sleeps through it), reads another bot's turns, or takes a retried
  // run's own queued turn for the beat before it.
  it('reads a heartbeat’s last beat and the bot’s last activity', async () => {
    const bot = await create('Heartbeat Bot');
    const automationId = testId<AutomationId>('6a1c4f9e-0000-4000-8000-0000000000b1');
    const props = {
      organizationId: bot.organizationId,
      botId: bot.id,
      requestedByUserId: userId,
      provider: 'glm' as const,
      model: 'glm-5.3',
      effort: null,
    };
    const at = async (turnId: string, iso: string) =>
      dataSource.query(`UPDATE bot_turn SET "createdAt" = $2 WHERE id = $1`, [turnId, iso]);
    const prefix = routinePrefix(automationId);
    const view = (ownSourceKey = 'automation-run:none') =>
      turns.findHeartbeatView(bot.organizationId, bot.id, prefix, ownSourceKey);

    expect(await view()).toEqual({ lastBeatAt: null, lastActivityAt: null });

    const message = sent(bot, 'Watch the release.');
    await turns.enqueue(message.turn, message.message, null);
    await at(message.turn.id, '2026-11-15T09:00:00Z');
    const beat = routineTurn(props, {
      automationId,
      runId: '6a1c4f9e-0000-4000-8000-0000000000b2',
      name: 'Heartbeat',
      instructions: 'Check in.',
    });
    await turns.enqueueOnce(beat.turn, beat.opening, null, null);
    await at(beat.turn.id, '2026-11-15T10:00:00Z');
    const other = routineTurn(props, {
      automationId: testId('6a1c4f9e-0000-4000-8000-0000000000b3'),
      runId: '6a1c4f9e-0000-4000-8000-0000000000b4',
      name: 'Sentry triage',
      instructions: 'Look at Sentry.',
    });
    await turns.enqueueOnce(other.turn, other.opening, null, null);
    await at(other.turn.id, '2026-11-15T10:30:00Z');

    // Another bot of the owner's asks from a routine: activity, unlike that routine's own turn.
    const askingBot = await create('Asking Bot');
    const asking = routineTurn(
      { ...props, botId: askingBot.id },
      {
        automationId: testId('6a1c4f9e-0000-4000-8000-0000000000b5'),
        runId: '6a1c4f9e-0000-4000-8000-0000000000b6',
        name: 'Release check',
        instructions: 'Ask the heartbeat bot.',
      },
    );
    await turns.enqueueOnce(asking.turn, asking.opening, null, null);
    const ask = BotTurnEntity.queueFromBot(asking.turn, {
      botId: bot.id,
      provider: 'glm',
      model: 'glm-5.3',
      effort: null,
      replyRequested: false,
    });
    const asked = BotMessageEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: ask.id,
      role: 'user',
      content: 'From another bot.',
      steps: [],
      position: 0,
    });
    await turns.enqueue(ask, asked, null);
    await at(ask.id, '2026-11-15T09:30:00Z');

    expect(await view()).toEqual({
      lastBeatAt: new Date('2026-11-15T10:00:00Z'),
      lastActivityAt: new Date('2026-11-15T09:30:00Z'),
    });
    // A retried dispatch of that beat's run finds its own turn queued: not a beat before it.
    expect(await view(beat.turn.sourceKey ?? '')).toEqual({
      lastBeatAt: null,
      lastActivityAt: new Date('2026-11-15T09:30:00Z'),
    });
    const elsewhere = await create('Quiet Bot');
    expect(
      await turns.findHeartbeatView(elsewhere.organizationId, elsewhere.id, prefix, 'none'),
    ).toEqual({
      lastBeatAt: null,
      lastActivityAt: null,
    });
  });

  // What breaks this: a turn that never reached the provider (a held run,
  // ending at once with no token) hiding the refusal before it, which
  // would let every other routine run reach the provider again.
  it('reads the last turn that reached the provider or failed, past the turns that never asked it', async () => {
    const bot = await create('Spent');
    async function ended(
      content: string,
      status: 'completed' | 'failed',
      props: Parameters<BotTurnEntity['end']>[2] = {},
    ) {
      const { turn, message } = sent(bot, content);
      await turns.enqueue(turn, message, null);
      const running = (await turns.findForRun(turn.id)).unwrap();
      running.start(new Date());
      await turns.claim(running);
      running.end(status, new Date(), props);
      await turns.finish(running, null);
      return turn.id;
    }
    expect((await turns.findLastOnProvider(bot.organizationId, bot.id, 'glm')).isNone()).toBe(true);
    const refused = await ended('One', 'failed', { error: 'Credit', failure: 'usage_limit' });
    await ended('Held', 'completed');
    expect(
      (await turns.findLastOnProvider(bot.organizationId, bot.id, 'glm')).unwrap(),
    ).toMatchObject({
      id: refused,
      failure: 'usage_limit',
    });
    expect((await turns.findLastOnProvider(bot.organizationId, bot.id, 'anthropic')).isNone()).toBe(
      true,
    );
    const answered = await ended('Two', 'completed', { inputTokens: 10, outputTokens: 2 });
    expect((await turns.findLastOnProvider(bot.organizationId, bot.id, 'glm')).unwrap().id).toBe(
      answered,
    );
    // By when it ended, whatever order they were sent in; and read off that
    // order's own index, not by sorting every turn the bot ever had.
    await dataSource.query(
      `UPDATE bot_turn SET "endedAt" = now() + interval '1 minute' WHERE id = $1`,
      [refused],
    );
    expect((await turns.findLastOnProvider(bot.organizationId, bot.id, 'glm')).unwrap().id).toBe(
      refused,
    );
    const [read] = await sentStatements(() =>
      turns.findLastOnProvider(bot.organizationId, bot.id, 'glm'),
    );
    if (!read) throw new Error('the read sends one statement');
    expect(await planOf(dataSource, read)).toContain('IDX_bot_turn_ended');
  });

  // What breaks this: a turn's line stored outside its turn's conversation, or
  // a look for the bot's console conversation before each of them.
  it('stores a turn’s line in the turn’s conversation without looking for the console’s', async () => {
    const bot = await create('Writer');
    const { turn, message } = sent(bot, 'One');
    await turns.enqueue(turn, message, null);
    const line = BotMessageEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      role: 'user',
      content: 'Two',
      steps: [],
      position: 1,
    });
    const statements = await sentStatements(() =>
      dataSource.transaction((manager) => messageWrites.insertWithin(manager, line)),
    );
    expect(statements.filter(({ sql }) => /bot_conversation/.test(sql))).toEqual([]);
    const stored: { same: boolean }[] = await dataSource.query(
      `SELECT m."conversationId" = t."conversationId" AS same
         FROM bot_message m JOIN bot_turn t ON t.id = m."turnId" WHERE m.id = $1`,
      [line.id],
    );
    expect(stored).toEqual([{ same: true }]);
  });

  // What breaks this: a contact past the hour's cap still reaching the bot, a
  // quiet chat paying for a busy one, or yesterday's messages counted.
  it('caps the turns a conversation starts in an hour, counting only its own and only that hour’s', async () => {
    const bot = await create('Capped');
    const [{ id: chat }]: { id: string }[] = await dataSource.query(
      `INSERT INTO bot_conversation ("organizationId", "botId", kind, "telegramAccountId", "chatId", "startsAtMessageId")
       VALUES ($1, $2, 'telegram', $3, '123', 0) RETURNING id`,
      [bot.organizationId, bot.id, await insertTelegramAccount()],
    );
    const write = async (sourceKey: string, conversationId: string) => {
      const turn = BotTurnEntity.queue({
        organizationId: bot.organizationId,
        botId: bot.id,
        requestedByUserId: userId,
        provider: 'glm',
        model: 'glm-5.3',
        effort: null,
        sourceKey,
        conversationId,
      });
      const opening = BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        conversationId,
        turnId: turn.id,
        role: 'user',
        content: sourceKey,
        steps: [],
        position: 0,
      });
      return (await turns.enqueueOnce(turn, opening, null, null, 2)).outcome;
    };
    await write('cap:other', bot.id);
    expect(await write('cap:one', chat)).toBe('waiting');
    expect(await write('cap:two', chat)).toBe('waiting');
    expect(await write('cap:three', chat)).toBe('busy');
    expect(await write('cap:other-again', bot.id)).toBe('waiting');
    await dataSource.query(
      `UPDATE bot_turn SET "createdAt" = now() - interval '2 hours'
        WHERE "botId" = $1 AND "sourceKey" = 'cap:one'`,
      [bot.id],
    );
    expect(await write('cap:four', chat)).toBe('waiting');
  });

  it('makes the end of a turn wait for the bot row a send holds', async () => {
    const bot = await create('Locked');
    const first = sent(bot, 'One');
    await turns.enqueue(first.turn, first.message, null);
    const running = (await turns.findForRun(first.turn.id)).unwrap();
    running.start(new Date());
    await turns.claim(running);
    running.end('completed', new Date());

    const holder = dataSource.createQueryRunner();
    await holder.connect();
    await holder.startTransaction();
    try {
      await holder.query(`SELECT id FROM bot WHERE id = $1 FOR NO KEY UPDATE`, [bot.id]);
      const finishing = turns.finish(running, null);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const [{ status }]: { status: string }[] = await dataSource.query(
        `SELECT status FROM bot_turn WHERE id = $1`,
        [first.turn.id],
      );
      expect(status).toBe('running');
      await holder.commitTransaction();
      expect(await finishing).toBe(true);
    } finally {
      if (holder.isTransactionActive) await holder.rollbackTransaction();
      await holder.release();
    }
  });

  /** A Telegram bot of the test's person, on a host of theirs: what a Telegram chat comes through. */
  async function insertTelegramAccount(): Promise<string> {
    const hostId = randomUUID();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    const [{ id }]: { id: string }[] = await dataSource.query(
      `INSERT INTO telegram_account ("organizationId", "userId", "hostId", label)
       VALUES ($1, $2, $3, 'Shop') RETURNING id`,
      [organizationId, userId, hostId],
    );
    return id;
  }

  // What breaks this: a Telegram chat reading the console's history (or the
  // other way), `/new` not starting afresh, or Clear history leaving a
  // channel's conversation behind.
  it('keeps a Telegram chat’s conversations apart from the console chat, split by /new in message order', async () => {
    const bot = await create('Telegram Bot');
    const conversations = botConversationRepository(dataSource);
    const chat = {
      kind: 'telegram' as const,
      organizationId,
      botId: bot.id,
      telegramAccountId: await insertTelegramAccount(),
      chatId: '123456789',
    };
    const console1 = sent(bot, 'In the console');
    await turns.enqueue(console1.turn, console1.message, null);

    const conversationId = await conversations.conversationAt(chat, '0', '10');
    expect(await conversations.conversationAt(chat, '0', '11')).toBe(conversationId);
    expect(
      (await conversations.findChannelChat(organizationId, conversationId)).unwrap(),
    ).toMatchObject(chat);
    const props = {
      organizationId,
      botId: bot.id,
      requestedByUserId: userId,
      provider: bot.provider,
      model: 'glm-5.3',
      effort: null,
    };
    const said = (conversation: string, messageId: string, text: string) =>
      telegramTurn(props, {
        conversationId: conversation,
        telegramAccountId: chat.telegramAccountId,
        chatId: chat.chatId,
        messageId,
        text,
      });
    const first = said(conversationId, '10', 'On Telegram');
    await turns.enqueueOnce(first.turn, first.opening, null, null);
    const twice = said(conversationId, '10', 'On Telegram');
    expect((await turns.enqueueOnce(twice.turn, twice.opening, null, null)).outcome).toBe(
      'existing',
    );
    const second = said(conversationId, '11', 'Again');
    await turns.enqueueOnce(second.turn, second.opening, null, null);

    const history = await messages.findHistory(
      organizationId,
      conversationId,
      second.turn.id,
      null,
      40,
    );
    expect(history.map((message) => message.content)).toEqual(['On Telegram']);
    const inConsole = await messages.findConversation(scope(), bot.id, 10);
    expect(inConsole.map((message) => message.content)).toEqual(['In the console']);
    expect((await turns.findForRun(second.turn.id)).unwrap().conversationId).toBe(conversationId);

    // /new as message 20, stored with the message 21 after it: whichever is
    // delivered first, 21 is in the conversation starting at 20, 12 (sent
    // before the /new) in the first, and a /new delivered again starts
    // nothing more.
    const next = await conversations.conversationAt(chat, '20', '21');
    expect(next).not.toBe(conversationId);
    expect(await conversations.conversationAt(chat, '20', '20')).toBe(next);
    expect(await conversations.conversationAt(chat, '20', '20')).toBe(next);
    expect(await conversations.conversationAt(chat, '0', '12')).toBe(conversationId);
    const [{ count: starts }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM bot_conversation WHERE "botId" = $1 AND kind = 'telegram'`,
      [bot.id],
    );
    expect(starts).toBe(2);

    // Bound to another bot and back: the first bot starts afresh, not where it left off.
    const other = await create('Other Bot');
    const elsewhere = await conversations.conversationAt({ ...chat, botId: other.id }, '20', '30');
    expect(elsewhere).not.toBe(next);
    const back = await conversations.conversationAt(chat, '20', '40');
    expect([conversationId, next]).not.toContain(back);
    expect(await conversations.conversationAt(chat, '20', '41')).toBe(back);

    // Clear history clears the console chat and the Telegram conversations
    // with no turn at work; a Telegram turn at work does not hold it up.
    expect(await turns.clearConversation(organizationId, bot.id)).toBe('busy');
    await dataSource.query(
      `UPDATE bot_turn SET status = 'completed' WHERE "botId" = $1 AND "conversationId" = $1`,
      [bot.id],
    );
    expect(await turns.clearConversation(organizationId, bot.id)).toBe('cleared');
    expect(await messages.findConversation(scope(), bot.id, 10)).toEqual([]);
    // The Telegram conversation with a turn at work stays; the idle ones go.
    expect(
      (await conversations.findChannelChat(organizationId, conversationId)).unwrap(),
    ).toMatchObject(chat);
    expect((await conversations.findChannelChat(organizationId, next)).isNone()).toBe(true);
    await dataSource.query(`UPDATE bot_turn SET status = 'completed' WHERE "botId" = $1`, [bot.id]);
    expect(await turns.clearConversation(organizationId, bot.id)).toBe('cleared');
    expect((await conversations.findChannelChat(organizationId, conversationId)).isNone()).toBe(
      true,
    );
  });

  // What breaks this: a bot deleted while it answers on Telegram, leaving the
  // Telegram bot answering as nobody.
  it('refuses to delete a bot while it answers on a Telegram bot, and deletes it once unbound', async () => {
    const bot = await create('Answering Bot');
    const accountId = await insertTelegramAccount();
    await dataSource.query(`UPDATE telegram_account SET "answeringBotId" = $2 WHERE id = $1`, [
      accountId,
      bot.id,
    ]);
    expect(await bots.delete(bot)).toEqual({ boundTo: 'telegram' });
    expect((await bots.findForTurn(organizationId, bot.id)).isSome()).toBe(true);
    await dataSource.query(`UPDATE telegram_account SET "answeringBotId" = NULL WHERE id = $1`, [
      accountId,
    ]);
    expect(await bots.delete(bot)).toBe('deleted');
  });

  describe('answering on Telegram', () => {
    const chatId = '123456789';
    let bot: BotEntity;
    let accountId: string;
    let wakeOn: WakeOnTelegramCommandHandler;

    beforeEach(async () => {
      bot = await create('Juno');
      accountId = await insertTelegramAccount();
      // The real bot lookup; a wake never reads a credential.
      const access = new BotModelAccessResolver(bots, turnCredentialsFake());
      wakeOn = new WakeOnTelegramCommandHandler(
        new BotChannelWakeResolver(
          botConversationRepository(dataSource),
          turns,
          access,
          systemClock,
        ),
      );
    });

    const wake = (
      messageId: string,
      overrides: Partial<ConstructorParameters<typeof WakeOnTelegramCommand>[0]> = {},
    ) =>
      wakeOn.execute(
        new WakeOnTelegramCommand({
          organizationId,
          userId,
          botId: bot.id,
          telegramAccountId: accountId,
          chatId,
          messageId,
          conversationStartsAt: '0',
          command: 'message',
          text: `Message ${messageId}`,
          repliesTo: null,
          metadata: { correlationId: randomUUID() },
          ...overrides,
        }),
      );

    async function telegramTurns(): Promise<
      { id: string; conversationId: string; sourceKey: string; status: string }[]
    > {
      return dataSource.query(
        `SELECT id, "conversationId", "sourceKey", status FROM bot_turn
          WHERE "botId" = $1 AND origin = 'telegram' ORDER BY "createdAt", id`,
        [bot.id],
      );
    }

    async function startsOf(conversationId: string): Promise<string> {
      const [{ startsAt }]: { startsAt: string }[] = await dataSource.query(
        `SELECT "startsAtMessageId"::text AS "startsAt" FROM bot_conversation WHERE id = $1`,
        [conversationId],
      );
      return startsAt;
    }

    const sourceOf = (messageId: string) =>
      telegramSourceKey({ telegramAccountId: accountId, chatId, messageId });

    async function claimed(turnId: string): Promise<BotTurnEntity> {
      const turn = (await turns.findForRun(turnId)).unwrap();
      turn.start(new Date());
      expect(await turns.claim(turn)).toBe('claimed');
      return turn;
    }

    // What breaks this: a redelivered message running twice, or a message
    // answered in a conversation other than the one its last /new started.
    it("queues one Telegram turn per owner's message in the conversation its last /new starts, however often it is delivered", async () => {
      await wake('9', { conversationStartsAt: '8' });
      await wake('9', { conversationStartsAt: '8' });

      const queued = await telegramTurns();
      expect(queued.map((turn) => turn.sourceKey)).toEqual([sourceOf('9')]);
      expect(await startsOf(queued[0]?.conversationId ?? '')).toBe('8');
      const opening: { content: string }[] = await dataSource.query(
        `SELECT content FROM bot_message WHERE "conversationId" = $1`,
        [queued[0]?.conversationId],
      );
      expect(opening.map((message) => message.content)).toEqual(['Message 9']);
    });

    // What breaks this: a question sent mid-work waiting for the work to end
    // (the two silent minutes on a phone), or, once the running turn took
    // it, the same message delivered again answered a second time.
    it('moves a message sent while the bot works into the running turn, and keeps a redelivery of it one turn', async () => {
      await wake('30');
      const [working] = await telegramTurns();
      const running = await claimed(working?.id ?? '');
      await wake('31', { text: 'Is the deploy one of them?' });
      const [, waiting] = await telegramTurns();
      expect(waiting).toMatchObject({ sourceKey: sourceOf('31'), status: 'queued' });

      const taken = await turns.takeSteers(running, (turn) => takesSteer(running, turn));
      expect(taken.map((steer) => steer.text)).toEqual(['Is the deploy one of them?']);
      const [, kept] = await telegramTurns();
      expect(kept).toMatchObject({ id: waiting?.id, status: 'completed' });

      await wake('31', { text: 'Is the deploy one of them?' });
      expect((await telegramTurns()).map((turn) => turn.sourceKey)).toEqual([
        sourceOf('30'),
        sourceOf('31'),
      ]);
    });

    // What breaks this: /new sent to the model as a message.
    it('starts a conversation at a /new itself and queues no turn for it', async () => {
      await wake('20', { command: 'new', conversationStartsAt: '20', text: '/new' });

      expect(await telegramTurns()).toEqual([]);
      const rows: { startsAt: string }[] = await dataSource.query(
        `SELECT "startsAtMessageId"::text AS "startsAt" FROM bot_conversation
          WHERE "botId" = $1 AND kind = 'telegram' AND "telegramAccountId" = $2`,
        [bot.id, accountId],
      );
      expect(rows).toEqual([{ startsAt: '20' }]);
      // The message after it is answered in that conversation.
      await wake('21', { conversationStartsAt: '20' });
      expect(await startsOf((await telegramTurns())[0]?.conversationId ?? '')).toBe('20');
    });

    // What breaks this: /stop cancelling the console's turn, or nothing;
    // findRunningIn matching on the bot instead of the conversation.
    it("stops only the running turn of the Telegram conversation, never the console's", async () => {
      const inConsole = await runningTurn(bot);
      await wake('30', { command: 'stop', text: '/stop' });
      expect(await turns.isCancelRequested(inConsole.id)).toBe(false);
      expect(await telegramTurns()).toEqual([]);

      await wake('31');
      inConsole.end('completed', new Date());
      expect(await turns.finish(inConsole, null)).toBe(true);
      const [onTelegram] = await telegramTurns();
      const running = await claimed(onTelegram?.id ?? '');

      await wake('32', { command: 'stop', text: '/stop' });

      expect(await turns.isCancelRequested(running.id)).toBe(true);
      expect(await turns.isCancelRequested(inConsole.id)).toBe(false);
      expect((await telegramTurns()).map((turn) => turn.sourceKey)).toEqual([sourceOf('31')]);
    });

    // What breaks this: a workspace bot that is not the owner's answering them.
    it('queues nothing for a bot the Telegram bot’s owner did not make', async () => {
      await wake('50', { userId: newId() });
      await wake('51', { userId: newId(), command: 'new', conversationStartsAt: '51' });

      expect(await telegramTurns()).toEqual([]);
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int AS count FROM bot_conversation WHERE "botId" = $1 AND kind = 'telegram'`,
        [bot.id],
      );
      expect(count).toBe(0);
    });

    // What breaks this: FK_bot_conversation_telegram_account turned into ON
    // DELETE CASCADE, wiping the owner's Telegram conversations on disconnect;
    // or findChannelChat losing its account check, so a
    // queued turn runs and answers on a deleted account.
    it('keeps the Telegram conversations and their messages when the Telegram bot is disconnected, and its queued turn has nowhere to answer', async () => {
      const inConsole = sent(bot, 'In the console');
      await turns.enqueue(inConsole.turn, inConsole.message, null);
      await wake('60');
      const [queued] = await telegramTurns();
      const conversationId = queued?.conversationId ?? '';
      const conversations = botConversationRepository(dataSource);
      const channel = new BotTurnChannelPolicy(conversations);
      const onTelegram = (await turns.findForRun(queued?.id ?? '')).unwrap();
      expect(await channel.answerable(onTelegram)).toBe(true);

      await dataSource.query(`DELETE FROM telegram_account WHERE id = $1`, [accountId]);

      const kept: { telegramAccountId: string | null }[] = await dataSource.query(
        `SELECT "telegramAccountId" FROM bot_conversation WHERE id = $1`,
        [conversationId],
      );
      expect(kept).toEqual([{ telegramAccountId: null }]);
      const said: { content: string }[] = await dataSource.query(
        `SELECT content FROM bot_message WHERE "conversationId" = $1`,
        [conversationId],
      );
      expect(said.map((row) => row.content)).toEqual(['Message 60']);
      expect((await conversations.findChannelChat(organizationId, conversationId)).isNone()).toBe(
        true,
      );
      expect(await channel.answerable((await turns.findForRun(onTelegram.id)).unwrap())).toBe(
        false,
      );
      expect(await channel.answerable((await turns.findForRun(inConsole.turn.id)).unwrap())).toBe(
        true,
      );
    });

    // What breaks this: the answer never sent because its job is not staged,
    // or sent twice because it is staged on every save or a racing second end.
    it('stages one reply job when a Telegram turn ends, none for a console turn, and none for a second end', async () => {
      await wake('70');
      const [queued] = await telegramTurns();
      const onTelegram = await claimed(queued?.id ?? '');
      onTelegram.end('completed', new Date());
      expect(await turns.finish(onTelegram, null)).toBe(true);
      const stale = BotTurnEntity.create({
        id: onTelegram.id,
        props: { ...onTelegram.getProps(), status: 'running' },
      });
      stale.end('failed', new Date());
      expect(await turns.finish(stale, null)).toBe(false);

      const inConsole = await runningTurn(bot);
      inConsole.end('completed', new Date());
      expect(await turns.finish(inConsole, null)).toBe(true);

      const jobs: { payload: { turnId: string } }[] = await dataSource.query(
        `SELECT payload FROM outbox_message
          WHERE topic = 'bot-turns' AND "eventName" = 'deliver-channel-reply'
            AND payload->>'turnId' = ANY ($1)`,
        [[onTelegram.id, inConsole.id]],
      );
      expect(jobs.map((job) => job.payload.turnId)).toEqual([onTelegram.id]);
    });
  });

  describe('a WhatsApp chat as a channel', () => {
    /** A linked number of the test's person, on a host of theirs. */
    async function insertWhatsappAccount(): Promise<string> {
      const hostId = randomUUID();
      await dataSource.query(
        `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
         VALUES ($1, $2, 'phonebox', 'key', $3)`,
        [hostId, userId, randomUUID()],
      );
      const [{ id }]: { id: string }[] = await dataSource.query(
        `INSERT INTO whatsapp_account ("organizationId", "userId", "hostId", label)
         VALUES ($1, $2, $3, 'Spare') RETURNING id`,
        [organizationId, userId, hostId],
      );
      return id;
    }

    let bot: BotEntity;
    let whatsappAccountId: string;
    let conversations: BotConversationRepository;
    // A JID at the column's full width: what `chatId` widened to.
    const chatId = `${'3'.repeat(113)}@s.whatsapp.net`;
    const chat = () => ({
      kind: 'whatsapp' as const,
      organizationId,
      botId: bot.id,
      whatsappAccountId,
      chatId,
    });

    beforeEach(async () => {
      bot = await create('Shop');
      whatsappAccountId = await insertWhatsappAccount();
      conversations = botConversationRepository(dataSource);
    });

    /** The turn the owner's message queues there (wave 2's `whatsappTurn`). */
    async function queueOnWhatsapp(conversationId: string, text: string): Promise<BotTurnEntity> {
      const props = {
        organizationId,
        botId: bot.id,
        requestedByUserId: userId,
        provider: bot.provider,
        model: 'glm-5.3',
        effort: null,
      };
      const turn = BotTurnEntity.queue({
        ...props,
        conversationId,
        origin: 'whatsapp',
        lane: 'owner',
        sourceKey: `whatsapp:${whatsappAccountId}:${randomUUID()}`,
      });
      const opening = BotMessageEntity.createNew({
        organizationId,
        botId: bot.id,
        conversationId,
        turnId: turn.id,
        role: 'user',
        content: text,
        steps: [],
        position: 0,
      });
      await turns.enqueueOnce(turn, opening, null, null);
      return turn;
    }

    // What breaks this: a WhatsApp chat's conversation made twice for one
    // start (two histories for one chat), the start compared as text, or a
    // JID longer than Telegram's 21-character ids refused by the column.
    it('opens one conversation per start in a WhatsApp chat, keyed by seq, and reads it back as that chat', async () => {
      const first = await conversations.conversationAt(chat(), '0', '9');
      expect(await conversations.conversationAt(chat(), '0', '10')).toBe(first);
      const [opened, again] = await Promise.all([
        conversations.conversationAt(chat(), '10', '11'),
        conversations.conversationAt(chat(), '10', '11'),
      ]);
      expect(opened).toBe(again);
      expect(opened).not.toBe(first);
      // seq 9 sorts before 10 as a number, so it stays in the first conversation.
      expect(await conversations.conversationAt(chat(), '0', '9')).toBe(first);
      const rows: { startsAt: string }[] = await dataSource.query(
        `SELECT "startsAtMessageId"::text AS "startsAt" FROM bot_conversation
          WHERE "whatsappAccountId" = $1 ORDER BY "startsAtMessageId"`,
        [whatsappAccountId],
      );
      expect(rows).toEqual([{ startsAt: '0' }, { startsAt: '10' }]);
      expect((await conversations.findChannelChat(organizationId, opened)).unwrap()).toEqual(
        chat(),
      );
      expect((await conversations.findChannelChat(organizationId, bot.id)).isNone()).toBe(true);
    });

    // What breaks this: a WhatsApp answer never sent because finish() still
    // stages the reply only for Telegram.
    it('stages the channel reply job when a WhatsApp turn ends', async () => {
      const conversationId = await conversations.conversationAt(chat(), '0', '1');
      const queued = await queueOnWhatsapp(conversationId, 'What sold today?');
      const running = (await turns.findForRun(queued.id)).unwrap();
      running.start(new Date());
      expect(await turns.claim(running)).toBe('claimed');
      running.end('completed', new Date());
      expect(await turns.finish(running, null)).toBe(true);

      const jobs: { eventName: string }[] = await dataSource.query(
        `SELECT "eventName" FROM outbox_message
          WHERE topic = 'bot-turns' AND payload->>'turnId' = $1
            AND "eventName" LIKE 'deliver-%'`,
        [running.id],
      );
      expect(jobs).toEqual([{ eventName: 'deliver-channel-reply' }]);
    });

    // What breaks this: FK_bot_conversation_whatsapp_account cascading, so
    // unlinking the number wipes the owner's history; or a queued turn
    // running after it, with nowhere to send its answer.
    it('keeps a WhatsApp conversation when its number is unlinked, and its queued turn has nowhere to answer', async () => {
      const conversationId = await conversations.conversationAt(chat(), '0', '1');
      const queued = await queueOnWhatsapp(conversationId, 'Still there?');
      const channel = new BotTurnChannelPolicy(conversations);
      expect(await channel.answerable(queued)).toBe(true);

      await dataSource.query(`DELETE FROM whatsapp_account WHERE id = $1`, [whatsappAccountId]);

      const kept: { whatsappAccountId: string | null }[] = await dataSource.query(
        `SELECT "whatsappAccountId" FROM bot_conversation WHERE id = $1`,
        [conversationId],
      );
      expect(kept).toEqual([{ whatsappAccountId: null }]);
      expect((await conversations.findChannelChat(organizationId, conversationId)).isNone()).toBe(
        true,
      );
      expect(await channel.answerable((await turns.findForRun(queued.id)).unwrap())).toBe(false);
    });

    // What breaks this: Clear history deleting only Telegram conversations,
    // so a WhatsApp chat's history survives it.
    it('clears idle WhatsApp and Telegram conversations with the console chat', async () => {
      const onWhatsapp = await conversations.conversationAt(chat(), '0', '1');
      const onTelegram = await conversations.conversationAt(
        {
          kind: 'telegram',
          organizationId,
          botId: bot.id,
          telegramAccountId: await insertTelegramAccount(),
          chatId: '123456789',
        },
        '0',
        '1',
      );
      const queued = await queueOnWhatsapp(onWhatsapp, 'Hello');
      await dataSource.query(`UPDATE bot_turn SET status = 'completed' WHERE id = $1`, [queued.id]);

      expect(await turns.clearConversation(organizationId, bot.id)).toBe('cleared');

      const left: { id: string }[] = await dataSource.query(
        `SELECT id FROM bot_conversation WHERE id = ANY ($1)`,
        [[onWhatsapp, onTelegram]],
      );
      expect(left).toEqual([]);
      const said: unknown[] = await dataSource.query(
        `SELECT 1 FROM bot_message WHERE "conversationId" = $1`,
        [onWhatsapp],
      );
      expect(said).toEqual([]);
    });

    // What breaks this: a bot that is a number's default deleted, leaving the
    // number answering as nobody (FK_whatsapp_account_answering_bot).
    it('refuses to delete a bot while it is a WhatsApp number’s default, and deletes it once unbound', async () => {
      await dataSource.query(`UPDATE whatsapp_account SET "answeringBotId" = $2 WHERE id = $1`, [
        whatsappAccountId,
        bot.id,
      ]);
      expect(await bots.delete(bot)).toEqual({ boundTo: 'whatsapp' });
      await dataSource.query(`UPDATE whatsapp_account SET "answeringBotId" = NULL WHERE id = $1`, [
        whatsappAccountId,
      ]);
      expect(await bots.delete(bot)).toBe('deleted');
    });
  });

  // What breaks this: a WhatsApp image the turn fetched that the chat cannot
  // show afterwards (unclaimed, then swept), or the message saved without it.
  it('keeps the image a turn read from a WhatsApp image, claimed by the message', async () => {
    const bot = await create('Image Bot');
    const photo = sent(bot, '[image]');
    const pending = BotMessageEntity.create({
      id: photo.message.id,
      props: { ...photo.message.getProps(), pendingMedia: { kind: 'whatsapp_image' } },
    });
    await turns.enqueue(photo.turn, pending, null);
    const opening = (await messages.findOpening(organizationId, photo.turn.id)).unwrap();
    const image = BotAttachmentEntity.upload(
      {
        organizationId: bot.organizationId,
        botId: bot.id,
        uploadedByUserId: null,
        mimeType: 'image/jpeg',
        sizeBytes: 4096,
        name: 'whatsapp-image.jpg',
      },
      'jpg',
    );
    await attachments.insert(image);

    opening.read('', [image.toMessageAttachment()]);
    await messages.saveReading(opening);

    expect((await messages.findOpening(organizationId, photo.turn.id)).unwrap()).toMatchObject({
      content: '',
      pendingMedia: null,
      attachments: [image.toMessageAttachment()],
    });
    const claimed = await attachments.findForMessage(organizationId, opening.id);
    expect(claimed.map((stored) => stored.id)).toEqual([image.id]);
  });

  // What breaks this: `view_image` loading an image of another conversation,
  // another bot or another workspace, or an upload no message carries yet.
  it('finds an image to look at again only in the conversation whose message carries it', async () => {
    const bot = await create('Viewing Bot');
    const photo = sent(bot, '[image]');
    const pending = BotMessageEntity.create({
      id: photo.message.id,
      props: { ...photo.message.getProps(), pendingMedia: { kind: 'whatsapp_image' } },
    });
    await turns.enqueue(photo.turn, pending, null);
    const opening = (await messages.findOpening(organizationId, photo.turn.id)).unwrap();
    const upload = (name: string) =>
      BotAttachmentEntity.upload(
        {
          organizationId: bot.organizationId,
          botId: bot.id,
          uploadedByUserId: null,
          mimeType: 'image/png',
          sizeBytes: 2048,
          name,
        },
        'png',
      );
    const carried = upload('image.png');
    const unsent = upload('draft.png');
    await attachments.insert(carried);
    await attachments.insert(unsent);
    opening.read('', [carried.toMessageAttachment()]);
    await messages.saveReading(opening);
    const other = await create('Other Viewing Bot');

    const found = await attachments.findInConversation(
      organizationId,
      bot.id,
      opening.conversationId,
      carried.id,
    );
    expect(found.unwrap().id).toBe(carried.id);
    const none = [
      [organizationId, bot.id, randomUUID(), carried.id],
      [organizationId, other.id, opening.conversationId, carried.id],
      [newId<OrganizationId>(), bot.id, opening.conversationId, carried.id],
      [organizationId, bot.id, opening.conversationId, unsent.id],
    ] as const;
    for (const [org, botId, conversationId, id] of none) {
      expect((await attachments.findInConversation(org, botId, conversationId, id)).isNone()).toBe(
        true,
      );
    }
  });

  // What breaks this: a voice note's words read but lost, so the next turn's history reads
  // "[voice note]"; the note read again on a retry; or the words written onto another
  // workspace's message.
  it('keeps the words a turn read from its pending media, with nothing left pending, in its workspace alone', async () => {
    const bot = await create('Voice Bot');
    const note = sent(bot, '[voice note]');
    const pending = BotMessageEntity.create({
      id: note.message.id,
      props: { ...note.message.getProps(), pendingMedia: { kind: 'whatsapp_voice_note' } },
    });
    await turns.enqueue(note.turn, pending, null);
    const opening = (await messages.findOpening(organizationId, note.turn.id)).unwrap();
    expect(opening.pendingMedia).toEqual({ kind: 'whatsapp_voice_note' });

    opening.read('[voice note, 0:12] Call the bank');
    await messages.saveReading(opening);

    expect((await messages.findOpening(organizationId, note.turn.id)).unwrap()).toMatchObject({
      content: '[voice note, 0:12] Call the bank',
      pendingMedia: null,
    });
    const other = await insertOrganization();
    const stranger = BotMessageEntity.create({
      id: opening.id,
      props: { ...opening.getProps(), organizationId: other, content: 'not theirs' },
    });
    await messages.saveReading(stranger);
    expect((await messages.findOpening(organizationId, note.turn.id)).unwrap()).toMatchObject({
      content: '[voice note, 0:12] Call the bank',
    });
  });

  it('stores the chat, makes the last message the sidebar line, and reads back history before a turn', async () => {
    const bot = await create('Glm Bot');
    const first = sent(bot, 'What is staging?');
    await turns.enqueue(first.turn, first.message, null);
    await messages.insert(
      BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId: first.turn.id,
        role: 'assistant',
        content: 'Staging is devbox.',
        steps: [],
        position: 1,
      }),
    );
    const second = sent(bot, 'And production?');
    await turns.enqueue(second.turn, second.message, null);

    const conversation = await messages.findConversation(scope(), bot.id, 10);
    expect(conversation.map((message) => message.content)).toEqual([
      'What is staging?',
      'Staging is devbox.',
      'And production?',
    ]);
    const history = await messages.findHistory(organizationId, bot.id, second.turn.id, null, 40);
    expect(history.map((message) => message.content)).toEqual([
      'What is staging?',
      'Staging is devbox.',
    ]);
    expect((await messages.findOpening(organizationId, second.turn.id)).unwrap()).toMatchObject({
      role: 'user',
      content: 'And production?',
    });
    const [{ lastMessagePreview }] = await dataSource.query(
      `SELECT "lastMessagePreview" FROM bot WHERE id = $1`,
      [bot.id],
    );
    expect(lastMessagePreview).toBe('And production?');
    // Another workspace reads none of it.
    const other = await insertOrganization();
    expect(await messages.findConversation(scopeOf(other), bot.id, 10)).toEqual([]);
  });

  // What breaks this: a quiet turn's narration staying in the chat, or
  // staying as the sidebar's line once the message is gone.
  it('takes back the words of a turn that ended quiet, only that turn’s, and puts the sidebar line back', async () => {
    const bot = await create('Glm Bot');
    const first = sent(bot, 'Watch Sentry.');
    await turns.enqueue(first.turn, first.message, null);
    const word = (turnId: string, content: string, position: number) =>
      BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId,
        role: 'assistant',
        content,
        steps: [],
        position,
      });
    const kept = word(first.turn.id, 'On it.', 1);
    await messages.insert(kept);
    const second = sent(bot, 'Run the check.');
    await turns.enqueue(second.turn, second.message, null);
    const narration = word(second.turn.id, 'Still closed, and you know.', 1);
    await messages.insert(narration);

    // Another bot of the workspace says the newest words of all.
    const other = await create('Grace');
    const elsewhere = sent(other, 'Hello, Grace.');
    await turns.enqueue(elsewhere.turn, elsewhere.message, null);
    await messages.insert(
      BotMessageEntity.createNew({
        ...word(elsewhere.turn.id, 'Hello.', 1).getProps(),
        botId: other.id,
        conversationId: other.id,
      }),
    );

    // Another turn's id for the same message removes nothing.
    await messages.removeTurnWords(first.turn, [narration.id]);
    expect(await messages.findTurnTexts(organizationId, second.turn.id)).toHaveLength(1);

    await messages.removeTurnWords(second.turn, [narration.id]);
    expect(await messages.findTurnTexts(organizationId, second.turn.id)).toEqual([]);
    expect(await messages.findTurnTexts(organizationId, first.turn.id)).toEqual(['On it.']);
    const line = async (id: string) => (await bots.findOneById(scope(), id)).unwrap().getProps();
    const stored = await messages.findConversation(scope(), bot.id, 10);
    const saidAt = (content: string) =>
      stored.find((message) => message.content === content)?.createdAt;
    // The unread dot goes back too: the bot last replied with the words that stay.
    expect(await line(bot.id)).toMatchObject({
      lastMessagePreview: 'Run the check.',
      lastMessageAt: saidAt('Run the check.'),
      lastReplyAt: saidAt('On it.'),
    });
    expect((await line(other.id)).lastMessagePreview).toBe('Hello.');

    await messages.removeTurnWords(first.turn, [kept.id]);
    expect((await line(bot.id)).lastReplyAt).toBeNull();
  });

  // What breaks this: a quiet turn's words taken back while the bot says new
  // ones elsewhere, and the older line written over them.
  it('leaves words said while a quiet turn’s are taken back as the sidebar line', async () => {
    const bot = await create('Glm Bot');
    const quiet = sent(bot, 'Run the check.');
    await turns.enqueue(quiet.turn, quiet.message, null);
    const word = (content: string, position: number) =>
      BotMessageEntity.createNew({
        ...quiet.message.getProps(),
        role: 'assistant',
        content,
        position,
      });
    const narration = word('Still closed.', 1);
    await messages.insert(narration);

    let removal: Promise<void> | undefined;
    await dataSource.transaction(async (manager) => {
      await messageWrites.insertWithin(manager, word('The site is down.', 2));
      removal = messages.removeTurnWords(quiet.turn, [narration.id]);
      await vi.waitFor(async () => {
        expect(await sessionsWaitingForALock(dataSource)).toBe(1);
      });
    });
    await removal;

    const stored = (await bots.findOneById(scope(), bot.id)).unwrap();
    expect(stored.lastMessagePreview).toBe('The site is down.');
  });

  // What breaks this: a tool's words written as they came, so a
  // PDF's NUL byte (`unsupported Unicode escape sequence`) or a lone
  // surrogate half (`invalid input syntax for type json`) makes Postgres
  // refuse the line's jsonb steps, or the bot's text column, and the turn dies.
  it('stores a call whose result holds a NUL byte or a lone surrogate, and the text the bot said after it', async () => {
    const bot = await create('Invoices');
    const { turn, message } = sent(bot, 'Gather the October invoices');
    await turns.enqueue(turn, message, null);
    const transcript = new TurnTranscript(turn);
    const stream = { write: vi.fn(), settle: vi.fn(), publish: vi.fn() };
    const write = new TurnWriteFactory(messages, botStreamFake(stream), systemClock).writer(turn);
    const events: BotEngineEvent[] = [
      {
        type: 'tool.started',
        callId: 'c1',
        name: 'read_mail_attachment',
        input: { part: '\u0000' },
      },
      {
        type: 'tool.finished',
        callId: 'c1',
        name: 'read_mail_attachment',
        output: 'Factura\u0000 total 120€ \uD800 end',
        isError: false,
      },
      { type: 'text.done', text: 'Total\u0000 120 \uDC00' },
    ];
    for (const event of events) {
      for (const written of transcript.apply(event)) await write(written);
    }

    const chat = await messages.findConversation(scope(), bot.id, 10);
    const line = chat.find((stored) => stored.role === 'activity');
    expect(line?.steps[0]).toMatchObject({
      input: { part: '' },
      output: 'Factura total 120€ � end',
      isError: false,
    });
    expect(chat.at(-1)?.content).toBe('Total 120 �');
  });

  // Sentry OPPENHEIMER-API-6. What breaks this: the turn's row deleted under
  // its worker (its bot deleted mid-turn, which cascades to bot_turn) read as
  // a write Postgres refused, so the turn is reported as a `storage` failure
  // of ours instead of ending quietly with the bot it belonged to.
  it('tells a turn deleted with its bot from a write Postgres refused', async () => {
    const bot = await create('Gone');
    const turn = await runningTurn(bot);
    const transcript = new TurnTranscript(turn);
    const stream = { write: vi.fn(), settle: vi.fn(), publish: vi.fn() };
    const write = new TurnWriteFactory(messages, botStreamFake(stream), systemClock).writer(turn);
    expect(await bots.delete(bot)).toBe('deleted');

    let refused: unknown = null;
    try {
      for (const written of transcript.apply({ type: 'text.done', text: 'Done.' })) {
        await write(written);
      }
    } catch (error) {
      refused = error;
    }

    expect(refused).toBeInstanceOf(TurnGoneError);
    expect(failureKindOf(refused)).not.toBe('storage');
    expect(stream.publish).not.toHaveBeenCalled();
  });

  // What breaks this: a refusal of the statement (a broken constraint, a
  // lost connection) read as one of its content, which fails a call for good
  // instead of the turn; or Postgres's content refusals not recognised.
  it('tells Postgres refusing a value from refusing the statement', async () => {
    const refusal = (sql: string) =>
      dataSource.query(sql).then(
        () => null,
        (error: unknown) => error,
      );
    expect(isDataException(await refusal(`SELECT '{"a":"\\u0000"}'::jsonb`))).toBe(true);
    expect(isDataException(await refusal(`SELECT '{"a":"\\ud800"}'::jsonb`))).toBe(true);
    expect(isDataException(await refusal(`SELECT 'nope'::uuid`))).toBe(true);
    const bot = await create('Twice');
    expect(
      isDataException(
        await refusal(
          `INSERT INTO bot (id, "organizationId", name, provider) SELECT id, "organizationId", name, provider FROM bot WHERE id = '${bot.id}'`,
        ),
      ),
    ).toBe(false);
  });

  // What breaks this: another bot's or another workspace's chat matching, or
  // web-search syntax passed through as a raw tsquery and failing on a stray
  // quote.
  it('searches one bot’s own words in its own workspace, with web-search syntax', async () => {
    const bot = await create('Searcher');
    const neighbour = await create('Neighbour');
    const asked = sent(bot, 'Where does the staging host live?');
    await turns.enqueue(asked.turn, asked.message, null);
    await messages.insert(
      BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId: asked.turn.id,
        role: 'assistant',
        content: 'The staging host is build-02, behind the VPN.',
        steps: [],
        position: 1,
      }),
    );
    const elsewhere = sent(neighbour, 'staging host for the neighbour');
    await turns.enqueue(elsewhere.turn, elsewhere.message, null);

    const hits = await messages.search(scope(), bot.id, 'staging host', 10);
    expect(hits.map((message) => message.content).sort()).toEqual([
      'The staging host is build-02, behind the VPN.',
      'Where does the staging host live?',
    ]);
    expect(await messages.search(scope(), bot.id, '"staging host is" -vpn', 10)).toEqual([]);
    // A stray quote is not an error: the syntax never refuses, and OR joins.
    expect(await messages.search(scope(), bot.id, 'build-02 OR "unclosed', 10)).toHaveLength(1);
    expect(
      await messages.search(scopeOf(await insertOrganization()), bot.id, 'staging', 10),
    ).toEqual([]);
  });

  it('cancels a queued turn and a running one only through its conditional writes', async () => {
    const bot = await create('Glm Bot');
    const { turn, message } = sent(bot, 'Wait');
    await turns.enqueue(turn, message, null);
    const loaded = (await turns.findForRun(turn.id)).unwrap();
    expect(await turns.requestCancel(loaded, new Date())).toBe(false);
    loaded.start(new Date());
    await turns.claim(loaded);
    expect(await turns.requestCancel(loaded, new Date())).toBe(true);
    expect(await turns.isCancelRequested(turn.id)).toBe(true);
  });

  it('moves a steer into the running turn once, deleting its queued turn, and leaves a message sent to wait', async () => {
    const bot = await create('Glm Bot');
    const running = sent(bot, 'What time is it?');
    await turns.enqueue(running.turn, running.message, null);
    const claimed = (await turns.findForRun(running.turn.id)).unwrap();
    claimed.start(new Date());
    expect(await turns.claim(claimed)).toBe('claimed');
    const waits = sent(bot, 'And after that?');
    const steer = sent(bot, 'Use Tokyo time.', { steer: true });
    expect(await turns.enqueue(waits.turn, waits.message, null)).toBe('waiting');
    expect(await turns.enqueue(steer.turn, steer.message, null)).toBe('waiting');
    const takes = (waiting: BotTurnEntity) => takesSteer(claimed, waiting);

    // Two asks race: the steer is taken by one of them only.
    const [one, two] = await Promise.all([
      turns.takeSteers(claimed, takes),
      turns.takeSteers(claimed, takes),
    ]);
    expect([...one, ...two]).toEqual([
      { turnId: steer.turn.id, messageId: steer.message.id, text: 'Use Tokyo time.' },
    ]);
    expect((await turns.findForRun(steer.turn.id)).isNone()).toBe(true);
    expect((await turns.findForRun(waits.turn.id)).unwrap().status).toBe('queued');
    // Taken and not placed yet (a worker that died here): it reads as the
    // turn's newest message, after what was stored when it was taken.
    const [held]: { turnId: string; position: number }[] = await dataSource.query(
      `SELECT "turnId", position FROM bot_message WHERE id = $1`,
      [steer.message.id],
    );
    expect(held).toEqual({ turnId: claimed.id, position: 1 });
    const unplaced = await messages.findConversation(scope(), bot.id, 10);
    expect(unplaced.map((message) => message.content)).toEqual([
      'What time is it?',
      'And after that?',
      'Use Tokyo time.',
    ]);
    // The send's answer, read after the take, is the turn that took it, never a 404.
    const answer = await new FindBotTurnQueryHandler(turns).execute(
      new FindBotTurnQuery(scope(), bot.id, steer.turn.id, steer.message.id),
    );
    expect(answer.id).toBe(claimed.id);
    await expect(
      new FindBotTurnQueryHandler(turns).execute(
        new FindBotTurnQuery(scope(), bot.id, steer.turn.id),
      ),
    ).rejects.toMatchObject({ code: 'BOTS_014' });

    // Put where the turn delivered it: the chat then reads it in that place.
    const line = BotMessageEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: claimed.id,
      role: 'assistant',
      content: 'Checking.',
      steps: [],
      position: 1,
    });
    await messages.insert(line);
    await messages.placeSteer(claimed, { messageId: steer.message.id, position: 2 }, new Date());
    const chat = await messages.findConversation(scope(), bot.id, 10);
    expect(chat.map((message) => [message.turnId, message.content])).toEqual([
      [claimed.id, 'What time is it?'],
      [waits.turn.id, 'And after that?'],
      [claimed.id, 'Checking.'],
      [claimed.id, 'Use Tokyo time.'],
    ]);
  });

  it('takes no steer Stop cancelled first, nor one with images', async () => {
    const bot = await create('Glm Bot');
    const running = sent(bot, 'Go');
    await turns.enqueue(running.turn, running.message, null);
    const claimed = (await turns.findForRun(running.turn.id)).unwrap();
    claimed.start(new Date());
    await turns.claim(claimed);
    const stopped = sent(bot, 'Never mind', { steer: true });
    await turns.enqueue(stopped.turn, stopped.message, null);
    const cancelled = (await turns.findForRun(stopped.turn.id)).unwrap();
    cancelled.end('cancelled', new Date());
    expect(await turns.finish(cancelled, null)).toBe(true);
    const pictured = sent(bot, 'Like this', { steer: true });
    await turns.enqueue(pictured.turn, pictured.message, null);
    await dataSource.query(`UPDATE bot_message SET attachments = $2::jsonb WHERE id = $1`, [
      pictured.message.id,
      JSON.stringify([{ id: randomUUID(), mimeType: 'image/png', sizeBytes: 1, name: 'x' }]),
    ]);

    expect(await turns.takeSteers(claimed, (waiting) => takesSteer(claimed, waiting))).toEqual([]);
    expect((await turns.findForRun(stopped.turn.id)).unwrap().status).toBe('cancelled');
    // Left as the turn it is: it runs next, with its images.
    expect((await turns.findForRun(pictured.turn.id)).unwrap().status).toBe('queued');
  });

  it('deletes a bot with its turns and messages', async () => {
    const bot = await create('Glm Bot');
    const { turn, message } = sent(bot, 'Bye');
    await turns.enqueue(turn, message, null);
    await bots.delete(bot);
    const [{ count }] = await dataSource.query(
      `SELECT (SELECT count(*) FROM bot_turn WHERE "botId" = $1) + (SELECT count(*) FROM bot_message WHERE "botId" = $1) AS count`,
      [bot.id],
    );
    expect(Number(count)).toBe(0);
  });

  function contextResolver(): BotTurnContextResolver {
    const sealer = providerKeySealerFake({
      isConfigured: () => true,
      seal: (plaintext) => Buffer.from(`sealed:${plaintext}`),
      open: (sealed) => sealed.toString().replace(/^sealed:/, ''),
    });
    // A key provider's turn never asks the ChatGPT resolver.
    const chatgpt = chatgptCredentialResolverFake();
    // An owner who is no longer a member: the turn still runs, reading no hosts.
    const owners = botOwnerScopeResolverFake({ resolve: async () => null });
    const files = botAttachmentFilesFake({
      store: async () => undefined,
      read: async (key: string) => Buffer.from(key),
      remove: async () => undefined,
    });
    const hosts = ownerHostsFake({ hostsOf: async () => [] });
    // The owner wrote nothing about themselves: the prompt has no such section.
    const people = personMemoryRepositoryFake({
      find: async (organizationId, userId) => ({
        organizationId,
        userId,
        about: '',
        updatedAt: null,
      }),
      put: async () => {
        throw new Error('a turn never writes what the person wrote');
      },
    });
    return new BotTurnContextResolver(
      new BotModelAccessResolver(bots, new TurnCredentialsResolver(credentials, sealer, chatgpt)),
      documents,
      memory,
      skills,
      people,
      messages,
      summaries,
      owners,
      hosts,
      turns,
      new BotTurnChannelPolicy(botConversationRepository(dataSource)),
      botToolboxOver(),
      botApprovalRequestFactoryFake(),
      botOwnerPermissionsResolverFake({ heldScopes: async () => new Set() }),
      new BotTurnOpeningResolver(
        messages,
        attachments,
        files,
        new BotOpeningMediaResolver(messages, new BotAttachmentStorePolicy(attachments, files), []),
      ),
      botSubagentRunnerFactoryFake({ create: () => ({ run: async () => [] }) }),
      botPermissionsResolverFake({ forBot: async () => NO_PERMISSIONS }),
      botRuleReviewerFactoryFake({
        create: () => ({ review: async () => ({ effect: 'none' }) }),
      }),
      botAutoReviewerFactoryFake({
        create: () => ({
          review: async () => ({
            outcome: 'ask',
            risk: 'high',
            authorization: 'none',
            reason: 'unused',
          }),
        }),
      }),
      new BotApprovalStartedPolicy(approvals),
      new BotTurnHoldPolicy(
        turns,
        turnCredentialsFake({
          keyLeftAfter: async () => false,
        }),
      ),
      // No turn here is a contact's on WhatsApp, so none is offered a voice reply.
      botVoiceReplyResolverFake({ maxChars: async () => null }),
      // No turn here is on a channel, so none has an answer held before it.
      botHeldReplyResolverFake({ before: async () => null }),
      // No bot here runs on its host.
      botHostConversationRepositoryFake({ find: async () => None, remember: async () => {} }),
      // Every turn here runs on the agent SDK, `bot_engine`'s default.
      flagEvaluatorFake({}, { bot_engine: 'sdk' }),
      systemClock,
    );
  }

  /** What the engine is sent for a turn that runs. */
  async function requestFor(turn: BotTurnEntity) {
    const shape = await contextResolver().resolve(turn, new Date());
    if (!shape) throw new Error('the turn had nothing to say');
    return shape.request;
  }

  it("reads a turn's bot, documents and memory in the turn's workspace, and never another's", async () => {
    const other = await insertOrganization();
    const theirs = await create('Theirs', { organization: other });
    await memory.insert(
      BotMemoryFactEntity.createNew({
        organizationId: other,
        botId: theirs.id,
        content: 'their secret',
        actor: userActor(userId),
      }),
      50,
    );
    await credentials.put(credential('my-key-1234'));
    await credentials.put(credential('their-key-5678', other));
    // A turn of this workspace that names the other workspace's bot.
    const stray = BotTurnEntity.queue({
      organizationId,
      botId: theirs.id,
      requestedByUserId: userId,
      provider: 'glm',
      model: 'glm-5.3',
      effort: null,
    });
    await expect(contextResolver().resolve(stray, new Date())).rejects.toMatchObject({
      code: 'BOTS_001',
    });
    expect((await bots.findForTurn(organizationId, theirs.id)).isNone()).toBe(true);
    expect(await documents.findAllForTurn(organizationId, theirs.id)).toEqual([]);
    expect(await memory.findAllForTurn(organizationId, theirs.id)).toEqual([]);

    const mine = await create('Mine');
    const { turn } = sent(mine, 'Hi');
    const context = await requestFor(turn);
    expect(context.apiKey).toBe('my-key-1234');
    expect(context.systemPrompt).toContain('You are Mine.');
    expect(context.systemPrompt).not.toContain('their secret');
    expect(context.message).toContain("The person's hosts could not be read just now");
    expect(context.tools).toEqual([]);
  });

  it("runs the skill a person's /<name> names, read in the turn's workspace and never another's", async () => {
    const skill = (botId: BotId, organization: OrganizationId, body: string) =>
      BotSkillEntity.createNew({
        organizationId: organization,
        botId,
        name: 'triage',
        description: 'Sorts a failing build.',
        body,
        actor: userActor(userId),
      });
    const other = await insertOrganization();
    const theirs = await create('Theirs', { organization: other });
    await skills.insert(skill(theirs.id, other, 'their steps'), 50);
    const mine = await create('Mine');
    await skills.insert(skill(mine.id, organizationId, 'Read the log, then label it.'), 50);
    await credentials.put(credential('my-key-1234'));
    const { turn, message } = sent(mine, '/triage the nightly build');
    await turns.enqueue(turn, message, null);

    const context = await requestFor(turn);
    expect(context.message).toContain(
      'The person ran your skill /triage. Follow it for this request. What they wrote after the command is its input.\n\n<skill name="triage">\nRead the log, then label it.\n</skill>\n\n/triage the nightly build',
    );
    expect(context.message).not.toContain('their steps');
    // What is stored is what the person typed; the skill rides this turn only.
    const [stored] = await dataSource.query(`SELECT content FROM bot_message WHERE id = $1`, [
      message.id,
    ]);
    expect(stored.content).toBe('/triage the nightly build');
  });
  async function asked(bot: BotEntity, summary = 'Start Claude Code on build-02') {
    const { turn, message } = sent(bot, 'Start it');
    await turns.enqueue(turn, message, null);
    return BotApprovalEntity.request({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      tool: 'sessions_start',
      input: { task: 'Fix it', project_id: randomUUID(), nested: { b: 1, a: [1, 2] } },
      summary,
    });
  }

  it('writes an “Always allow” with the yes, and rolls the yes back when the grants are full', async () => {
    const bot = await create('Granter');
    const { turn, message } = sent(bot, 'Start it');
    await turns.enqueue(turn, message, null);
    const card = BotApprovalEntity.request({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      tool: 'comment_on_pull_request',
      input: { body: 'LGTM' },
      summary: 'Comment on acme/docs#4',
      subject: { kind: 'repository', key: 'i-1:7', label: 'acme/docs' },
      sharesOutside: true,
    });
    await approvals.insertPending(card);
    const standing = () =>
      dataSource.query(
        `SELECT "tool", "decision", "subjectLabel" FROM bot_tool_permission WHERE "botId" = $1`,
        [bot.id],
      );

    // Past the cap: nothing is written, and the card still waits.
    const full = (await approvals.findOne(scope(), bot.id, card.id)).unwrap();
    full.approve(userId, new Date(), null, 'subject');
    const permission = full.standing();
    if (!permission) throw new Error('a yes for the subject leaves a grant');
    await expect(
      approvals.saveTransition(full, {
        runCall: { by: 'Ana' },
        standing: { permission, maxGrants: 0 },
      }),
    ).rejects.toMatchObject({ code: 'BOTS_034' });
    expect(await standing()).toEqual([]);
    expect((await approvals.findOne(scope(), bot.id, card.id)).unwrap()).toMatchObject({
      status: 'pending',
      sharesOutside: true,
      subject: { kind: 'repository', key: 'i-1:7', label: 'acme/docs' },
    });

    const granted = (await approvals.findOne(scope(), bot.id, card.id)).unwrap();
    granted.approve(userId, new Date(), null, 'subject');
    const grant = granted.standing();
    if (!grant) throw new Error('a yes for the subject leaves a grant');
    expect(
      await approvals.saveTransition(granted, {
        runCall: { by: 'Ana' },
        standing: { permission: grant, maxGrants: 100 },
      }),
    ).toBe(true);
    expect(await standing()).toEqual([
      { tool: 'comment_on_pull_request', decision: 'allow', subjectLabel: 'acme/docs' },
    ]);
    expect((await approvals.findOne(scope(), bot.id, card.id)).unwrap().reach).toBe('subject');
  });

  /** A card of questions on the bot's turn, waiting for its owner. */
  async function questioned(bot: BotEntity, question = 'Which repository?') {
    const { turn, message } = sent(bot, 'Release it');
    await turns.enqueue(turn, message, null);
    return BotQuestionEntity.ask({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      questions: [
        {
          header: null,
          question,
          multiSelect: false,
          options: [
            { label: 'acme/web', description: null },
            { label: 'acme/api', description: null },
          ],
        },
      ],
      summary: question,
    });
  }

  it('stores a card of questions answered, and refuses an answered card without its answers', async () => {
    const bot = await create('Questioner');
    const card = await questioned(bot);
    expect(await questions.insertPending(card)).toBe('inserted');
    const stored = (await questions.findPending(organizationId, bot.id)).unwrap();
    expect(stored.questions.map((question) => question.question)).toEqual(['Which repository?']);
    stored.answer(userId, new Date(), [{ picks: [1], other: 'and tag it' }]);
    expect(await questions.saveTransition(stored)).toBe(true);
    expect((await questions.findOne(scope(), bot.id, card.id)).unwrap()).toMatchObject({
      status: 'answered',
      answers: [{ picks: [1], other: 'and tag it' }],
    });
    // The loser of a race writes nothing.
    const stale = card;
    stale.expire(new Date());
    expect(await questions.saveTransition(stale)).toBe(false);
    await expect(
      dataSource.query(`UPDATE bot_question SET answers = NULL WHERE id = $1`, [card.id]),
    ).rejects.toThrow(/CHK_bot_question_answers/);
    // Another workspace cannot read it.
    expect(
      (await questions.findOne(scopeOf(await insertOrganization()), bot.id, card.id)).isNone(),
    ).toBe(true);
  });

  /** A form on the bot's turn, waiting for its owner. */
  async function formed(bot: BotEntity, title = 'Release details') {
    const { turn, message } = sent(bot, 'Release it');
    await turns.enqueue(turn, message, null);
    return BotFormEntity.ask({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      spec: botFormSpecSchema.parse({
        title,
        fields: [
          { id: 'version', kind: 'text', label: 'Version', required: true },
          { id: 'replicas', kind: 'number', label: 'Replicas', min: 1, max: 5 },
        ],
      }),
    });
  }

  it('stores a form submitted, its spec and values read back whole, and refuses one submitted without values', async () => {
    const bot = await create('Former');
    const form = await formed(bot);
    expect(await forms.insertPending(form)).toBe('inserted');
    const stored = (await forms.findPending(organizationId, bot.id)).unwrap();
    expect(stored.spec).toEqual(form.spec);
    expect(await forms.findPendingBotIds(scope())).toContain(bot.id);
    stored.submit(userId, new Date(), { version: 'v2.4.0', replicas: '3' });
    expect(await forms.saveTransition(stored)).toBe(true);
    expect((await forms.findOne(scope(), bot.id, form.id)).unwrap()).toMatchObject({
      status: 'submitted',
      values: { version: 'v2.4.0', replicas: 3 },
    });
    expect(await forms.findPendingBotIds(scope())).not.toContain(bot.id);
    // The loser of a race writes nothing.
    form.expire(new Date());
    expect(await forms.saveTransition(form)).toBe(false);
    await expect(
      dataSource.query(`UPDATE bot_form SET "values" = NULL WHERE id = $1`, [form.id]),
    ).rejects.toThrow(/CHK_bot_form_values/);
    // Another workspace cannot read it.
    expect(
      (await forms.findOne(scopeOf(await insertOrganization()), bot.id, form.id)).isNone(),
    ).toBe(true);
  });

  it('keeps one card up per bot across all three kinds: a form waits on questions, and questions on a form', async () => {
    const bot = await create('Three kinds');
    expect(await questions.insertPending(await questioned(bot, 'Which branch?'))).toBe('inserted');
    expect(await forms.insertPending(await formed(bot))).toEqual({ waiting: 'Which branch?' });
    const pending = (await questions.findPending(organizationId, bot.id)).unwrap();
    pending.expire(new Date());
    expect(await questions.saveTransition(pending)).toBe(true);
    expect(await forms.insertPending(await formed(bot, 'Deploy details'))).toBe('inserted');
    expect(await questions.insertPending(await questioned(bot))).toEqual({
      waiting: 'Deploy details',
    });
    expect(await approvals.insertPending(await asked(bot, 'Merge it'))).toEqual({
      waiting: 'Deploy details',
    });

    const racer = await create('Racing forms');
    const outcomes = await Promise.all([
      questions.insertPending(await questioned(racer, 'Which one?')),
      forms.insertPending(await formed(racer)),
    ]);
    expect(outcomes.filter((outcome) => outcome === 'inserted')).toHaveLength(1);
  });

  it('keeps one card up per bot across both kinds: questions wait on an approval, and the other way round', async () => {
    const bot = await create('One at a time');
    const approval = await asked(bot, 'Start Claude Code on build-02');
    expect(await approvals.insertPending(approval)).toBe('inserted');
    const blocked = await questioned(bot);
    expect(await questions.insertPending(blocked)).toEqual({
      waiting: 'Start Claude Code on build-02',
    });
    expect((await questions.findPending(organizationId, bot.id)).isNone()).toBe(true);

    const decided = (await approvals.findPending(organizationId, bot.id)).unwrap();
    decided.deny(userId, new Date(), 'no');
    expect(await approvals.saveTransition(decided)).toBe(true);
    const card = await questioned(bot, 'Which branch?');
    expect(await questions.insertPending(card)).toBe('inserted');
    expect(await approvals.insertPending(await asked(bot, 'Merge it'))).toEqual({
      waiting: 'Which branch?',
    });

    // Raised at once, one of the two lands and the other is told to wait.
    const racer = await create('Racing cards');
    const outcomes = await Promise.all([
      approvals.insertPending(await asked(racer, 'Run it')),
      questions.insertPending(await questioned(racer, 'Which one?')),
    ]);
    expect(outcomes.filter((outcome) => outcome === 'inserted')).toHaveLength(1);
  });

  it('keeps one card waiting per bot: a second is refused until the first is decided', async () => {
    const bot = await create('Asker');
    const first = await asked(bot, 'First');
    expect(await approvals.insertPending(first)).toBe('inserted');
    expect(await approvals.insertPending(await asked(bot, 'Second'))).toEqual({ waiting: 'First' });
    // Another bot asks on its own.
    expect(await approvals.insertPending(await asked(await create('Other')))).toBe('inserted');

    const stored = (await approvals.findPending(organizationId, bot.id)).unwrap();
    expect(stored).toMatchObject({ summary: 'First', input: first.input });
    stored.deny(userId, new Date(), 'no');
    expect(await approvals.saveTransition(stored)).toBe(true);
    expect((await approvals.findPending(organizationId, bot.id)).isNone()).toBe(true);
    expect(await approvals.insertPending(await asked(bot, 'Third'))).toBe('inserted');
    const listed = await approvals.findForBot(scope(), bot.id, undefined, 50);
    expect(listed.items.map((approval) => approval.status)).toEqual(['pending', 'denied']);
    expect((await approvals.findForBot(scope(), bot.id, 'denied', 50)).items).toHaveLength(1);
    // Another workspace sees none of them.
    expect(
      (await approvals.findForBot(scopeOf(await insertOrganization()), bot.id, undefined, 50))
        .items,
    ).toEqual([]);
  });

  // What breaks this: the list read as one page of the newest 50, so the
  // older cards are out of reach, or a cursor that skips or repeats the cards
  // that share a `createdAt` (the tie the id breaks).
  it("walks a bot's cards past one page, each once, newest first, in one status or all", async () => {
    const bot = await create('Many cards');
    const first = await asked(bot, 'Card 0');
    expect(await approvals.insertPending(first)).toBe('inserted');
    const decided = (await approvals.findPending(organizationId, bot.id)).unwrap();
    decided.deny(userId, new Date(), 'no');
    expect(await approvals.saveTransition(decided)).toBe(true);
    const stored = await dataSource
      .getRepository(BotApprovalOrmEntity)
      .findOneByOrFail({ id: decided.id });
    // Two cards to a millisecond, so the id has to break the tie.
    const copies = Array.from({ length: 56 }, (_, index) => ({
      ...stored,
      id: randomUUID(),
      summary: `Card ${index + 1}`,
      createdAt: new Date(Date.UTC(2026, 10, 1, 9, 0, 0, Math.floor(index / 2))),
    }));
    await dataSource.getRepository(BotApprovalOrmEntity).save(copies);
    expect(await approvals.insertPending(await asked(bot, 'Waiting'))).toBe('inserted');

    const walk = async (status: 'denied' | undefined) => {
      const seen: string[] = [];
      const sizes: number[] = [];
      let after: ReturnType<typeof botApprovalListCursor.decode> | undefined;
      do {
        const page = await approvals.findForBot(scope(), bot.id, status, 50, after);
        seen.push(...page.items.map((approval) => approval.id));
        sizes.push(page.items.length);
        after = page.next
          ? botApprovalListCursor.decode(botApprovalListCursor.encode(status, page.next), status)
          : undefined;
      } while (after && sizes.length < 5);
      return { seen, sizes };
    };

    const rows = await dataSource
      .getRepository(BotApprovalOrmEntity)
      .find({ where: { botId: bot.id }, order: { createdAt: 'DESC', id: 'DESC' } });
    const all = await walk(undefined);
    expect(all.sizes).toEqual([50, 8]);
    expect(all.seen).toEqual(rows.map((row) => row.id));
    const denied = await walk('denied');
    expect(denied.sizes).toEqual([50, 7]);
    expect(denied.seen).toEqual(rows.filter((row) => row.status === 'denied').map((row) => row.id));
    expect(new Set(denied.seen).size).toBe(57);
  });

  it("reads the workspace's cards in one status across its bots, newest first, and stages each move's event", async () => {
    const ops = await create('Ops');
    const docs = await create('Docs');
    const first = await asked(ops, 'First');
    expect(await approvals.insertPending(first)).toBe('inserted');
    const second = await asked(docs, 'Second');
    expect(await approvals.insertPending(second)).toBe('inserted');
    const elsewhere = await insertOrganization();
    const foreign = await asked(await create('Theirs', { organization: elsewhere }));
    expect(await approvals.insertPending(foreign)).toBe('inserted');

    const pendingIds = async (limit: number | null = null) =>
      (await approvals.findInWorkspace(scope(), 'pending', limit)).map((card) => card.id);
    expect(await pendingIds()).toEqual([second.id, first.id]);
    expect(await pendingIds(1)).toEqual([second.id]);
    // The sidebar's own read: the same cards' bots, in the same order, no card read.
    expect(await approvals.findPendingBotIds(scope())).toEqual([docs.id, ops.id]);

    const stale = (await approvals.findOne(scope(), ops.id, first.id)).unwrap();
    const decided = (await approvals.findOne(scope(), ops.id, first.id)).unwrap();
    decided.deny(userId, new Date(), 'no');
    expect(await approvals.saveTransition(decided)).toBe(true);
    // The loser of the race stages nothing: its move never happened.
    stale.expire(new Date());
    expect(await approvals.saveTransition(stale)).toBe(false);

    expect(await pendingIds()).toEqual([second.id]);
    expect(
      (await approvals.findInWorkspace(scope(), 'denied', 100)).map((card) => card.id),
    ).toEqual([first.id]);
    const staged: { aggregateId: string; status: string; botId: BotId }[] = await dataSource.query(
      `SELECT "aggregateId", payload->>'status' AS status, payload->>'botId' AS "botId"
       FROM outbox_message
       WHERE "eventName" = 'BotApprovalChangedDomainEvent' AND "aggregateId" = ANY($1)
       ORDER BY "createdAt", id`,
      [[first.id, second.id]],
    );
    expect(staged).toEqual([
      { aggregateId: first.id, status: 'pending', botId: ops.id },
      { aggregateId: second.id, status: 'pending', botId: docs.id },
      { aggregateId: first.id, status: 'denied', botId: ops.id },
    ]);
  });

  it('stages no event for a card refused as a second one waiting', async () => {
    const bot = await create('Twice');
    await approvals.insertPending(await asked(bot));
    const refused = await asked(bot);
    expect(await approvals.insertPending(refused)).toEqual({ waiting: refused.summary });
    const [{ count }]: { count: string }[] = await dataSource.query(
      `SELECT count(*) FROM outbox_message WHERE "aggregateId" = $1`,
      [refused.id],
    );
    expect(count).toBe('0');
  });

  it('lets one decision win however many land at once: the rest lose and change nothing', async () => {
    const bot = await create('Racer');
    const card = await asked(bot);
    await approvals.insertPending(card);
    const copies = await Promise.all(
      Array.from({ length: 6 }, () => approvals.findOne(scope(), bot.id, card.id)),
    );
    const decided = copies.map((copy, index) => {
      const approval = copy.unwrap();
      if (index % 3 === 0) approval.approve(userId, new Date());
      else if (index % 3 === 1) approval.deny(userId, new Date(), 'no');
      else approval.expire(new Date());
      return approval;
    });
    const won = await Promise.all(decided.map((approval) => approvals.saveTransition(approval)));
    expect(won.filter(Boolean)).toHaveLength(1);
    const winner = decided[won.indexOf(true)];
    const stored = (await approvals.findOne(scope(), bot.id, card.id)).unwrap();
    expect(stored.status).toBe(winner.status);
    // The winner's next write is conditioned on what it stored.
    if (winner.status === 'approved') {
      winner.recordResult('Started session s-1.', false);
      expect(await approvals.saveTransition(winner)).toBe(true);
    }
  });

  it('opens a decision’s turn with an event: read back as its opening, never the sidebar line', async () => {
    const bot = await create('Reporter');
    const { turn, message } = sent(bot, 'Before');
    await turns.enqueue(turn, message, null);
    const next = BotTurnEntity.queue({
      organizationId,
      botId: bot.id,
      requestedByUserId: userId,
      provider: 'glm',
      model: 'glm-5.3',
      effort: null,
    });
    const event = BotMessageEntity.createNew({
      organizationId,
      botId: bot.id,
      turnId: next.id,
      role: 'event',
      content: 'Ana approved: Start Claude Code\nIt ran: Started session s-1.',
      event: {
        kind: 'approval',
        outcome: 'approved',
        tool: 'sessions_start',
        summary: 'Start it',
        sessionId: null,
      },
      steps: [],
      position: 0,
    });
    expect(await turns.enqueue(next, event, null)).toBe('waiting');
    expect((await messages.findOpening(organizationId, next.id)).unwrap()).toMatchObject({
      role: 'event',
      event: { kind: 'approval', outcome: 'approved', tool: 'sessions_start', summary: 'Start it' },
      content: event.content,
    });
    const [{ lastMessagePreview }] = await dataSource.query(
      `SELECT "lastMessagePreview" FROM bot WHERE id = $1`,
      [bot.id],
    );
    expect(lastMessagePreview).toBe('Before');
  });

  it('writes a stopping no’s line with the decision, outside any turn, and queues no turn; a loser writes none', async () => {
    const bot = await create('Stopper');
    const card = await asked(bot);
    await approvals.insertPending(card);
    const [first, second] = await Promise.all([
      approvals.findOne(scope(), bot.id, card.id),
      approvals.findOne(scope(), bot.id, card.id),
    ]);
    const winner = first.unwrap();
    winner.deny(userId, new Date(), 'Not now');
    const line = stoppedLine(winner, 'Ana');
    expect(await approvals.saveTransition(winner, { line })).toBe(true);
    const loser = second.unwrap();
    loser.deny(userId, new Date());
    const lost = stoppedLine(loser, 'Ana');
    expect(await approvals.saveTransition(loser, { line: lost })).toBe(false);

    const [{ count }]: { count: number }[] = await dataSource.query(
      `SELECT count(*)::int AS count FROM bot_turn WHERE "botId" = $1`,
      [bot.id],
    );
    expect(count).toBe(1);
    const conversation = await messages.findConversation(scope(), bot.id, 10);
    expect(conversation.find((message) => message.id === line.id)).toMatchObject({
      turnId: null,
      role: 'event',
      event: { kind: 'approval', outcome: 'stopped', approvalId: card.id },
    });
    expect(conversation.some((message) => message.id === lost.id)).toBe(false);
  });

  it('deletes a bot’s approvals with it', async () => {
    const bot = await create('Gone');
    await approvals.insertPending(await asked(bot));
    await bots.delete(bot);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM bot_approval WHERE "botId" = $1`,
      [bot.id],
    );
    expect(count).toBe(0);
  });

  it('stages the approved call’s job with the yes, writes its result once, and queues the report with it', async () => {
    await dataSource.query(`DELETE FROM outbox_message`);
    const bot = await create('Runner');
    const card = await asked(bot);
    await approvals.insertPending(card);
    const loaded = (await approvals.findOne(scope(), bot.id, card.id)).unwrap();
    loaded.approve(userId, new Date(), ['bots:write']);
    expect(await approvals.saveTransition(loaded, { runCall: { by: 'Ana' } }, null)).toBe(true);
    const jobs: { topic: string; payload: { approvalId: string; by: string } }[] =
      await dataSource.query(
        `SELECT topic, payload FROM outbox_message WHERE topic = 'bot-approvals'`,
      );
    expect(jobs).toEqual([{ topic: 'bot-approvals', payload: { approvalId: card.id, by: 'Ana' } }]);

    // Two runs of the job: the first result lands with its report, the second writes nothing.
    const runs = await Promise.all([approvals.findForRun(card.id), approvals.findForRun(card.id)]);
    const [first, second] = runs.map((found) => found.unwrap());
    expect(first.decidedWithScopes).toEqual(['bots:write']);
    first.recordResult('Started session s-1.', false);
    second.recordResult('Started session s-1.', false);
    const report = () => {
      const { turn, message } = sent(bot, 'unused');
      const opening = BotMessageEntity.createNew({
        organizationId,
        botId: bot.id,
        turnId: turn.id,
        role: 'event',
        content: 'Ana approved: x',
        event: {
          kind: 'approval',
          outcome: 'approved',
          tool: 'sessions_start',
          summary: 'x',
          sessionId: null,
        },
        steps: [],
        position: message.position,
      });
      return { turn, opening };
    };
    expect(await approvals.saveTransition(first, { continuation: report() }, null)).toBe(true);
    expect(await approvals.saveTransition(second, { continuation: report() }, null)).toBe(false);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM bot_message WHERE "botId" = $1 AND "role" = 'event'`,
      [bot.id],
    );
    expect(count).toBe(1);
  });

  // What breaks this: an approved call's words stored as they
  // came, so a NUL makes Postgres refuse the result, the job retries, and
  // the guard that stops a retry (a stored result) never holds: the call
  // runs again.
  it('stores an approved call’s result that holds a NUL byte', async () => {
    const bot = await create('Mailer');
    const card = await asked(bot);
    await approvals.insertPending(card);
    const loaded = (await approvals.findOne(scope(), bot.id, card.id)).unwrap();
    loaded.approve(userId, new Date(), ['bots:write']);
    expect(await approvals.saveTransition(loaded, {}, null)).toBe(true);

    const run = (await approvals.findForRun(card.id)).unwrap();
    run.recordResult('Sent\u0000 the invoice', false);
    expect(await approvals.saveTransition(run, {}, null)).toBe(true);
    const [{ result }] = await dataSource.query(`SELECT result FROM bot_approval WHERE id = $1`, [
      card.id,
    ]);
    expect(result).toBe('Sent the invoice');
  });

  it('refuses an event with nothing said about it, and a message that is not an event saying one', async () => {
    const bot = await create('Strict');
    const { turn, message } = sent(bot, 'Hi');
    await turns.enqueue(turn, message, null);
    await expect(
      dataSource.query(
        `INSERT INTO bot_message ("organizationId", "botId", "conversationId", "turnId", "role", "content", "position") VALUES ($1, $2, $2, $3, 'event', 'x', 1)`,
        [organizationId, bot.id, turn.id],
      ),
    ).rejects.toMatchObject({ driverError: { constraint: 'CHK_bot_message_event' } });
  });
  // What breaks this: an outbox redelivery writing a routine's line twice, a
  // bot deleted since failing the listener forever, a turn's history or the
  // summarizer losing the lines that belong to no turn.
  it('writes a routine’s line outside any turn once, reads it back in the chat and the history', async () => {
    const bot = await create('Routines');
    const line = routineActivityLine({
      id: randomUUID(),
      organizationId,
      botId: bot.id,
      automationId: newId(),
      runId: null,
      name: 'Morning PR digest',
      activity: 'paused',
      reason: 'bot_provider_missing',
      // Delivered late: the line still says when it happened.
      at: systemClock.now().subtract(Duration.hours(1)).toDate(),
    });
    expect(await messages.insertOnce(line)).toBe(true);
    expect(await messages.insertOnce(line)).toBe(false);

    const { turn, message } = sent(bot, 'Why did it stop?');
    await turns.enqueue(turn, message, null);
    const conversation = await messages.findConversation(scope(), bot.id, 10);
    expect(conversation.map((item) => [item.turnId, item.role])).toEqual([
      [null, 'event'],
      [turn.id, 'user'],
    ]);
    expect(conversation[0].event).toMatchObject({
      activity: 'paused',
      reason: 'bot_provider_missing',
    });
    expect(conversation[0].createdAt).toEqual(line.createdAt);
    const history = await messages.findHistory(organizationId, bot.id, turn.id, null, 40);
    expect(history.map((item) => item.id)).toEqual([line.id]);
    const uncovered = await messages.findUncovered(organizationId, bot.id, null, 10);
    // The line has no turn to wait for; the queued message still waits on its own.
    expect(uncovered.map((item) => [item.id, item.turnEnded])).toEqual([
      [line.id, true],
      [message.id, false],
    ]);

    // A bot deleted since: the line has nowhere to go, and nothing is stored.
    const gone = routineActivityLine({
      id: randomUUID(),
      organizationId,
      botId: newId(),
      automationId: newId(),
      runId: null,
      name: 'Gone',
      activity: 'deleted',
      reason: null,
      at: new Date(),
    });
    expect(await messages.insertOnce(gone)).toBe(false);
    await expect(
      dataSource.query(
        `INSERT INTO bot_message ("organizationId", "botId", "conversationId", "role", "content", "position") VALUES ($1, $2, $2, 'user', 'x', 0)`,
        [organizationId, bot.id],
      ),
    ).rejects.toMatchObject({ driverError: { constraint: 'CHK_bot_message_turn' } });
  });

  /** A bot with `count` messages, alternating yours and its, one turn each pair; oldest first. */
  async function talked(
    bot: BotEntity,
    count: number,
    padding = '',
  ): Promise<SummarizableMessage[]> {
    for (let index = 0; index < count; index += 2) {
      const { turn, message } = sent(bot, `Question ${index}${padding}`);
      await turns.enqueue(turn, message, null);
      const running = (await turns.findForRun(turn.id)).unwrap();
      running.start(new Date());
      await turns.claim(running);
      const answer = BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId: turn.id,
        role: 'assistant',
        content: `Answer ${index}`,
        steps: [],
        position: 1,
      });
      await messages.insert(answer);
      running.end('completed', new Date());
      await turns.finish(running, null);
    }
    // The ids, and the times as the database stored them.
    return messages.findUncovered(bot.organizationId, bot.id, null, 100);
  }

  function summaryOf(
    bot: BotEntity,
    through: SummarizableMessage,
    content: string,
    version: number,
  ): BotConversationSummaryEntity {
    return BotConversationSummaryEntity.create({
      id: bot.id,
      props: {
        organizationId: bot.organizationId,
        botId: bot.id,
        content,
        coversThroughMessageId: through.id,
        coversThroughCreatedAt: through.createdAt,
        version,
      },
    });
  }

  it('stores one first summary of two racing jobs: the other writes nothing', async () => {
    const bot = await create('Summarized');
    const conversation = await talked(bot, 6);
    const first = (content: string) =>
      BotConversationSummaryEntity.first({
        organizationId: bot.organizationId,
        botId: bot.id,
        content,
        through: conversation[3],
      });
    const [a, b] = [first('Written by A'), first('Written by B')];
    const outcomes = await Promise.all([summaries.save(a), summaries.save(b)]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const winner = outcomes[0] ? a : b;
    expect(winner.versionAtLoad).toBe(1);
    expect((outcomes[0] ? b : a).versionAtLoad).toBe(0);
    const stored = (await summaries.findForBot(organizationId, bot.id)).unwrap();
    expect(stored).toMatchObject({
      content: winner.content,
      coversThroughMessageId: conversation[3].id,
      versionAtLoad: 1,
    });
  });

  it('lets one of two revisions read at the same version win, and the loser change nothing', async () => {
    for (let round = 0; round < 10; round++) {
      const bot = await create(`Racing ${round}`);
      const conversation = await talked(bot, 8);
      const seed = BotConversationSummaryEntity.first({
        organizationId: bot.organizationId,
        botId: bot.id,
        content: 'Seed',
        through: conversation[1],
      });
      expect(await summaries.save(seed)).toBe(true);
      const a = (await summaries.findForBot(organizationId, bot.id)).unwrap();
      const b = (await summaries.findForBot(organizationId, bot.id)).unwrap();
      a.revise('Through five', conversation[5]);
      b.revise('Through three', conversation[3]);
      const outcomes = await Promise.all([summaries.save(a), summaries.save(b)]);
      expect(outcomes.filter(Boolean)).toHaveLength(1);
      const stored = (await summaries.findForBot(organizationId, bot.id)).unwrap();
      const winner = outcomes[0] ? a : b;
      expect(stored).toMatchObject({
        content: winner.content,
        coversThroughMessageId: winner.coversThroughMessageId,
        versionAtLoad: 2,
      });
    }
  });

  it('never moves the cutoff back, even from the version it was read at', async () => {
    const bot = await create('Forward');
    const conversation = await talked(bot, 6);
    expect(await summaries.save(summaryOf(bot, conversation[3], 'Through three', 0))).toBe(true);
    // A writer with the current version but an older cutoff.
    expect(await summaries.save(summaryOf(bot, conversation[1], 'Through one', 1))).toBe(false);
    // And one that names the cutoff it already has.
    expect(await summaries.save(summaryOf(bot, conversation[3], 'Again', 1))).toBe(false);
    const stored = (await summaries.findForBot(organizationId, bot.id)).unwrap();
    expect(stored).toMatchObject({ content: 'Through three', versionAtLoad: 1 });
  });

  it('refuses a cutoff that is another bot’s message', async () => {
    const bot = await create('Mine');
    const other = await create('Other');
    const theirs = await talked(other, 2);
    await talked(bot, 2);
    expect(await summaries.save(summaryOf(bot, theirs[1], 'Stolen', 0))).toBe(false);
    expect((await summaries.findForBot(organizationId, bot.id)).isNone()).toBe(true);
  });

  it('reads history and what is uncovered from just after the cutoff, to the microsecond', async () => {
    const bot = await create('Cutoff');
    const conversation = await talked(bot, 6);
    expect(await summaries.save(summaryOf(bot, conversation[2], 'Through two', 0))).toBe(true);
    const uncovered = await messages.findUncovered(organizationId, bot.id, conversation[2].id, 100);
    expect(uncovered.map((message) => message.id)).toEqual(
      conversation.slice(3).map((message) => message.id),
    );
    const { turn, message } = sent(bot, 'Next');
    await turns.enqueue(turn, message, null);
    const history = await messages.findHistory(
      organizationId,
      bot.id,
      turn.id,
      conversation[2].id,
      100,
    );
    expect(history.map((item) => item.content)).toEqual(['Answer 2', 'Question 4', 'Answer 4']);
  });

  it('never folds a queued turn’s message: the cutoff stops before the first turn not ended', async () => {
    const bot = await create('Busy');
    // Forty questions of about a thousand tokens, every turn ended: past the trigger.
    await talked(bot, 80, ` ${'x'.repeat(4_000)}`);
    // A turn runs; while it does, the next message is queued; then the running
    // turn answers, after the queued message was stored.
    const running = sent(bot, 'Deploy it');
    await turns.enqueue(running.turn, running.message, null);
    const claimed = (await turns.findForRun(running.turn.id)).unwrap();
    claimed.start(new Date());
    await turns.claim(claimed);
    const queued = sent(bot, 'And then the docs');
    expect(await turns.enqueue(queued.turn, queued.message, null)).toBe('waiting');
    await messages.insert(
      BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId: running.turn.id,
        role: 'assistant',
        content: 'Deploying.',
        steps: [],
        position: 1,
      }),
    );
    claimed.end('completed', new Date());
    await turns.finish(claimed, null);

    const uncovered = await messages.findUncovered(organizationId, bot.id, null, 100);
    const byId = new Map(uncovered.map((message) => [message.id, message]));
    expect(byId.get(running.message.id)?.turnEnded).toBe(true);
    expect(byId.get(queued.message.id)?.turnEnded).toBe(false);
    const plan = planSummary(uncovered);
    const folded = new Set([...(plan?.fold ?? []), ...(plan?.rest ?? [])].map((item) => item.id));
    expect(plan).not.toBeNull();
    expect(folded.has(queued.message.id)).toBe(false);
    // Nor anything after it, though its turn ended.
    expect(uncovered.at(-1)?.content).toBe('Deploying.');
    expect(folded.has(uncovered.at(-1)?.id ?? '')).toBe(false);
    expect(plan?.through.createdAt.getTime()).toBeLessThan(
      byId.get(queued.message.id)?.createdAt.getTime() ?? 0,
    );
  });

  it('stages a summarizing job on the outbox', async () => {
    await dataSource.query(`DELETE FROM outbox_message WHERE topic = 'bot-summaries'`);
    const bot = await create('Staged');
    await summaries.stageSummarize(organizationId, bot.id, 'corr-1');
    const rows: { payload: { organizationId: OrganizationId; botId: BotId } }[] =
      await dataSource.query(`SELECT payload FROM outbox_message WHERE topic = 'bot-summaries'`);
    expect(rows.map((row) => row.payload)).toEqual([{ organizationId, botId: bot.id }]);
  });

  it('deletes a bot’s summary with it', async () => {
    const bot = await create('Gone');
    const conversation = await talked(bot, 2);
    await summaries.save(summaryOf(bot, conversation[1], 'Bye', 0));
    await bots.delete(bot);
    expect((await summaries.findForBot(organizationId, bot.id)).isNone()).toBe(true);
  });

  /** Every row of the bot's conversation, by table. */
  async function conversationRows(botId: BotId) {
    const [row] = await dataSource.query(
      `SELECT
         (SELECT count(*)::int FROM bot_turn WHERE "botId" = $1) AS turns,
         (SELECT count(*)::int FROM bot_message WHERE "botId" = $1) AS messages,
         (SELECT count(*)::int FROM bot_approval WHERE "botId" = $1) AS approvals,
         (SELECT count(*)::int FROM bot_conversation_summary WHERE "botId" = $1) AS summaries`,
      [botId],
    );
    return row as { turns: number; messages: number; approvals: number; summaries: number };
  }

  /** A conversation with a summary and a pending card on an ended turn: everything Clear erases. */
  async function fullConversation(bot: BotEntity) {
    const conversation = await talked(bot, 4);
    await summaries.save(summaryOf(bot, conversation[1], 'Earlier: two questions', 0));
    const { turn, message } = sent(bot, 'Start it');
    await turns.enqueue(turn, message, null);
    const running = (await turns.findForRun(turn.id)).unwrap();
    running.start(new Date());
    await turns.claim(running);
    const card = BotApprovalEntity.request({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      tool: 'sessions_start',
      input: { task: 'Fix it' },
      summary: 'Start Claude Code',
    });
    expect(await approvals.insertPending(card)).toBe('inserted');
    running.end('completed', new Date());
    expect(await turns.finish(running, null)).toBe(true);
  }

  it('clears every turn, message, card and summary of the bot, its sidebar line, and nothing of another bot', async () => {
    const bot = await create('Cleared');
    const other = await create('Kept');
    await fullConversation(bot);
    await fullConversation(other);
    const before = await conversationRows(other.id);
    expect(await conversationRows(bot.id)).toEqual({
      turns: 3,
      messages: 5,
      approvals: 1,
      summaries: 1,
    });

    expect(await turns.clearConversation(organizationId, bot.id)).toBe('cleared');

    expect(await conversationRows(bot.id)).toEqual({
      turns: 0,
      messages: 0,
      approvals: 0,
      summaries: 0,
    });
    expect(await conversationRows(other.id)).toEqual(before);
    const rows: { id: string; lastMessagePreview: string | null; lastMessageAt: Date | null }[] =
      await dataSource.query(
        `SELECT id, "lastMessagePreview", "lastMessageAt" FROM bot WHERE id = ANY($1)`,
        [[bot.id, other.id]],
      );
    expect(rows.find((row) => row.id === bot.id)).toMatchObject({
      lastMessagePreview: null,
      lastMessageAt: null,
    });
    expect(rows.find((row) => row.id === other.id)?.lastMessagePreview).toBe('Start it');
    // The bot itself, its documents and its memory stay.
    expect((await documents.findAll(scope(), bot.id)).length).toBe(2);
  });

  it('refuses to clear while a turn is queued or running, and deletes nothing', async () => {
    const bot = await create('Busy');
    await talked(bot, 2);
    const { turn, message } = sent(bot, 'Still working?');
    await turns.enqueue(turn, message, null);
    const before = await conversationRows(bot.id);
    expect(await turns.clearConversation(organizationId, bot.id)).toBe('busy');
    const running = (await turns.findForRun(turn.id)).unwrap();
    running.start(new Date());
    await turns.claim(running);
    expect(await turns.clearConversation(organizationId, bot.id)).toBe('busy');
    expect(await conversationRows(bot.id)).toEqual(before);
  });

  it('clears nothing for a bot in another workspace', async () => {
    const bot = await create('Elsewhere');
    await talked(bot, 2);
    expect(await turns.clearConversation(await insertOrganization(), bot.id)).toBe('missing');
    expect((await conversationRows(bot.id)).messages).toBe(2);
  });

  // What breaks this: a long running turn whose first blocks fell out of the
  // conversation's window, counted short, so the console drew them again live.
  it('counts each turn’s stored blocks of text in all, not its activity lines', async () => {
    const bot = await create('Blocks');
    const { turn, message } = sent(bot, 'Write a lot');
    await turns.enqueue(turn, message, null);
    const line = (role: 'assistant' | 'activity', content: string, position: number) =>
      BotMessageEntity.createNew({
        organizationId: bot.organizationId,
        botId: bot.id,
        turnId: turn.id,
        role,
        content,
        steps: [],
        position,
      });
    await messages.insert(line('assistant', 'One.', 1));
    await messages.insert(line('activity', '', 2));
    await messages.insert(line('assistant', 'Two.', 3));
    expect(await messages.countTextBlocks(scope(), [turn.id, randomUUID()])).toEqual(
      new Map([[turn.id, 2]]),
    );
    expect(await messages.countTextBlocks(scope(), [])).toEqual(new Map());
    const other = await insertOrganization();
    expect(await messages.countTextBlocks(scopeOf(other), [turn.id])).toEqual(new Map());
  });

  it('counts the whole chat and reads it all back a page at a time, oldest first', async () => {
    const bot = await create('Long');
    await talked(bot, 10);
    expect(await messages.countConversation(scope(), bot.id)).toBe(10);
    const read: string[] = [];
    let after: BotMessageEntity | null = null;
    for (;;) {
      const page = await messages.findExportPage(scope(), bot.id, after, 3);
      read.push(...page.map((message) => message.content));
      if (page.length < 3) break;
      after = page[page.length - 1] ?? null;
    }
    expect(read).toEqual(
      [0, 2, 4, 6, 8].flatMap((index) => [`Question ${index}`, `Answer ${index}`]),
    );
    const other = await insertOrganization();
    expect(await messages.countConversation(scopeOf(other), bot.id)).toBe(0);
    expect(await messages.findExportPage(scopeOf(other), bot.id, null, 3)).toEqual([]);
  });

  // What breaks this: a page boundary that skips or repeats a message (a
  // cursor on time alone, where a question and its answer share a
  // millisecond), so a chat scrolled up loses history or draws it twice.
  it('reads the chat backwards a page at a time before a message, each page oldest first', async () => {
    const bot = await create('Scrolled');
    await talked(bot, 10);
    const read: string[] = [];
    let page = await messages.findConversation(scope(), bot.id, 3);
    while (page.length > 0) {
      read.unshift(...page.map((message) => message.content));
      page = await messages.findConversation(scope(), bot.id, 3, page[0]?.id);
    }
    expect(read).toEqual(
      [0, 2, 4, 6, 8].flatMap((index) => [`Question ${index}`, `Answer ${index}`]),
    );

    // A cursor is only ever this chat's, in this workspace.
    const [newest] = await messages.findConversation(scope(), bot.id, 1);
    const elsewhere = await create('Elsewhere');
    await talked(elsewhere, 2);
    expect(await messages.findConversation(scope(), elsewhere.id, 3, newest?.id)).toEqual([]);
    const other = await insertOrganization();
    expect(await messages.findConversation(scopeOf(other), bot.id, 3, newest?.id)).toEqual([]);
  });

  /** A turn `asking` queues on `target` through `message_bot` or `ask_bot`. */
  function fromBot(
    asking: BotTurnEntity,
    target: BotEntity,
    sender: BotEntity,
    ask = true,
    attachments: BotAttachmentEntity[] = [],
  ) {
    const turn = BotTurnEntity.queueFromBot(asking, {
      botId: target.id,
      provider: 'glm',
      model: 'glm-5.3',
      effort: null,
      replyRequested: ask,
    });
    const message = BotMessageEntity.createNew({
      organizationId: target.organizationId,
      botId: target.id,
      turnId: turn.id,
      role: 'event',
      content: 'Which task is PR 412?',
      steps: [],
      position: 0,
      attachments: attachments.map((image) => image.toMessageAttachment()),
      event: {
        kind: 'bot_message',
        fromBotId: sender.id,
        fromBotName: sender.name,
        expectsReply: ask,
      },
    });
    return { turn, message };
  }

  /** `sent`, already running: the turn a bot calls its tools from. */
  async function runningTurn(bot: BotEntity): Promise<BotTurnEntity> {
    const yours = sent(bot, 'Ask Grace which task PR 412 is.');
    await turns.enqueue(yours.turn, yours.message, null);
    const turn = (await turns.findForRun(yours.turn.id)).unwrap();
    turn.start(new Date());
    expect(await turns.claim(turn)).toBe('claimed');
    return turn;
  }

  const allow = () => ({ allowed: true }) as const;

  it('runs your waiting message before a bot’s that came first, oldest first within each lane', async () => {
    await dataSource.query(`DELETE FROM outbox_message`);
    const ada = await create('Ada');
    const grace = await create('Grace');
    const asking = await runningTurn(ada);
    const busy = await runningTurn(grace);
    const fromAda = fromBot(asking, grace, ada, false);
    expect((await turns.enqueueFromBot(fromAda.turn, fromAda.message, null, allow)).outcome).toBe(
      'waiting',
    );
    const yours = sent(grace, 'Mine first');
    expect(await turns.enqueue(yours.turn, yours.message, null)).toBe('waiting');

    busy.end('completed', new Date());
    expect(await turns.finish(busy, null)).toBe(true);
    const staged = await stagedTurns();
    expect(staged.at(-1)).toBe(yours.turn.id);
    expect(staged).not.toContain(fromAda.turn.id);
  });

  it('decides an ask on the chain as stored: its bots, your message’s included, and its asks, answers not counted', async () => {
    const ada = await create('Ada');
    const grace = await create('Grace');
    const hopper = await create('Hopper');
    const asking = await runningTurn(ada);
    const seen: unknown[] = [];
    const record = (state: unknown) => {
      seen.push(state);
      return { allowed: true } as const;
    };
    const toGrace = fromBot(asking, grace, ada);
    expect((await turns.enqueueFromBot(toGrace.turn, toGrace.message, null, record)).outcome).toBe(
      'staged',
    );
    const toHopper = fromBot(asking, hopper, ada, false);
    await turns.enqueueFromBot(toHopper.turn, toHopper.message, null, record);
    expect(seen[0]).toEqual({ bots: [ada.id], asks: 0 });
    expect(seen[1]).toMatchObject({ asks: 1 });
    expect(new Set((seen[1] as { bots: string[] }).bots)).toEqual(new Set([ada.id, grace.id]));

    const refused = fromBot(asking, grace, ada);
    const outcome = await turns.enqueueFromBot(refused.turn, refused.message, null, () => ({
      allowed: false,
      refusal: 'circle',
    }));
    expect(outcome).toEqual({ outcome: 'refused', refusal: 'circle' });
    expect((await turns.findForRun(refused.turn.id)).isNone()).toBe(true);
  });

  it('decides two asks of one chain one after the other, so its budget is never overspent', async () => {
    const ada = await create('Ada');
    const asking = await runningTurn(ada);
    const targets = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => create(`Bot ${n}`)));
    const budget = 3;
    const outcomes = await Promise.all(
      targets.map((target) => {
        const { turn, message } = fromBot(asking, target, ada, false);
        return turns.enqueueFromBot(turn, message, null, (state) =>
          state.asks < budget ? { allowed: true } : { allowed: false, refusal: 'spent' },
        );
      }),
    );
    expect(outcomes.filter((o) => o.outcome !== 'refused')).toHaveLength(budget);
  });

  it('refuses an ask once the chain’s first turn is cleared from its chat', async () => {
    const ada = await create('Ada');
    const grace = await create('Grace');
    const asking = await runningTurn(ada);
    const chained = BotTurnEntity.queueFromBot(asking, {
      botId: grace.id,
      provider: 'glm',
      model: 'glm-5.3',
      effort: null,
      replyRequested: false,
    });
    await dataSource.query(`DELETE FROM bot_turn WHERE id = $1`, [asking.id]);
    const message = fromBot(asking, grace, ada, false).message;
    const orphan = BotMessageEntity.createNew({ ...message.getProps(), turnId: chained.id });
    expect(await turns.enqueueFromBot(chained, orphan, null, allow)).toEqual({
      outcome: 'chain_gone',
    });
  });

  it('stages the answer’s job when an ask ends, and none when a message that asked for none ends', async () => {
    await dataSource.query(`DELETE FROM outbox_message`);
    const ada = await create('Ada');
    const grace = await create('Grace');
    const hopper = await create('Hopper');
    const asking = await runningTurn(ada);
    const ask = fromBot(asking, grace, ada, true);
    const tell = fromBot(asking, hopper, ada, false);
    await turns.enqueueFromBot(ask.turn, ask.message, null, allow);
    await turns.enqueueFromBot(tell.turn, tell.message, null, allow);
    for (const id of [ask.turn.id, tell.turn.id]) {
      const turn = (await turns.findForRun(id)).unwrap();
      turn.start(new Date());
      expect(await turns.claim(turn)).toBe('claimed');
      turn.end('completed', new Date());
      expect(await turns.finish(turn, null)).toBe(true);
    }
    const jobs: { payload: { turnId: string } }[] = await dataSource.query(
      `SELECT payload FROM outbox_message WHERE topic = 'bot-turns' AND "eventName" = 'deliver-bot-answer'`,
    );
    expect(jobs.map((job) => job.payload.turnId)).toEqual([ask.turn.id]);
  });

  it('queues an ask’s answer once, however many deliveries race, and reads the asked turn’s text back', async () => {
    const ada = await create('Ada');
    const grace = await create('Grace');
    const asking = await runningTurn(ada);
    const ask = fromBot(asking, grace, ada, true);
    await turns.enqueueFromBot(ask.turn, ask.message, null, allow);
    const asked = (await turns.findForRun(ask.turn.id)).unwrap();
    asked.start(new Date());
    await turns.claim(asked);
    for (const [position, content] of ['Looking.', 'PR 412 is task 7.'].entries()) {
      await messages.insert(
        BotMessageEntity.createNew({
          organizationId,
          botId: grace.id,
          turnId: asked.id,
          role: 'assistant',
          content,
          steps: [],
          position: position + 1,
        }),
      );
    }
    asked.end('completed', new Date());
    await turns.finish(asked, null);
    expect(await messages.findTurnTexts(organizationId, asked.id)).toEqual([
      'Looking.',
      'PR 412 is task 7.',
    ]);

    const answer = () => {
      const turn = BotTurnEntity.queueAnswer(asked, {
        botId: ada.id,
        provider: 'glm',
        model: 'glm-5.3',
        effort: null,
      });
      const message = BotMessageEntity.createNew({
        organizationId,
        botId: ada.id,
        turnId: turn.id,
        role: 'event',
        content: 'PR 412 is task 7.',
        steps: [],
        position: 0,
        event: {
          kind: 'bot_reply',
          fromBotId: grace.id,
          fromBotName: 'Grace',
          outcome: 'answered',
        },
      });
      return turns.enqueueAnswer(turn, message, null);
    };
    const outcomes = await Promise.all([answer(), answer(), answer()]);
    expect(outcomes.filter((outcome) => outcome === 'duplicate')).toHaveLength(2);
    const [{ count }]: { count: number }[] = await dataSource.query(
      `SELECT count(*)::int AS count FROM bot_turn WHERE "answersTurnId" = $1`,
      [asked.id],
    );
    expect(count).toBe(1);
  });

  it('claims the images another bot sent with its message, copied as the receiving bot’s own, and never a person’s upload', async () => {
    const ada = await create('Ada');
    const grace = await create('Grace');
    const asking = await runningTurn(ada);
    const copy = BotAttachmentEntity.upload(
      {
        organizationId: grace.organizationId,
        botId: grace.id,
        uploadedByUserId: null,
        mimeType: 'image/png',
        sizeBytes: 2048,
        name: 'screenshot.png',
      },
      'png',
    );
    await attachments.insert(copy);
    const persons = await uploaded(grace);
    const ask = fromBot(asking, grace, ada, true, [copy, persons]);
    expect((await turns.enqueueFromBot(ask.turn, ask.message, null, allow)).outcome).toBe('staged');

    const claimed = await attachments.findForMessage(organizationId, ask.message.id);
    expect(claimed.map((image) => image.id)).toEqual([copy.id]);
  });

  it('keeps a turn another bot asked for when that bot is deleted, losing only the link', async () => {
    const ada = await create('Ada');
    const grace = await create('Grace');
    const asking = await runningTurn(ada);
    const ask = fromBot(asking, grace, ada, true);
    await turns.enqueueFromBot(ask.turn, ask.message, null, allow);
    await dataSource.query(`DELETE FROM bot WHERE id = $1`, [ada.id]);
    const kept = (await turns.findForRun(ask.turn.id)).unwrap();
    expect(kept).toMatchObject({ askedByBotId: null, askedByTurnId: null, chainId: asking.id });
    const [opening] = await messages.findConversation(scope(), grace.id, 10);
    expect(opening.event).toEqual({
      kind: 'bot_message',
      fromBotId: ada.id,
      fromBotName: 'Ada',
      expectsReply: true,
    });
  });

  async function uploaded(bot: BotEntity): Promise<BotAttachmentEntity> {
    const image = BotAttachmentEntity.upload(
      {
        organizationId: bot.organizationId,
        botId: bot.id,
        uploadedByUserId: userId,
        mimeType: 'image/png',
        sizeBytes: 1024,
        name: 'screenshot.png',
      },
      'png',
    );
    await attachments.insert(image);
    return image;
  }

  function sentWith(bot: BotEntity, images: BotAttachmentEntity[]) {
    const { turn, message } = sent(bot, 'What is this?');
    const withImages = BotMessageEntity.createNew({
      ...message.getProps(),
      attachments: images.map((image) => image.toMessageAttachment()),
    });
    return { turn, message: withImages };
  }

  it('sends an image with one message only: a second send of it writes nothing', async () => {
    const bot = await create('Vision');
    const image = await uploaded(bot);
    const first = sentWith(bot, [image]);
    const second = sentWith(bot, [image]);

    expect(await turns.enqueue(first.turn, first.message, null)).toBe('staged');
    expect(await turns.enqueue(second.turn, second.message, null)).toBe('attachments_taken');

    const [stored] = await attachments.findForMessage(organizationId, first.message.id);
    expect(stored).toMatchObject({ id: image.id, messageId: first.message.id });
    const rows: { id: string }[] = await dataSource.query(
      `SELECT id FROM bot_turn WHERE "botId" = $1`,
      [bot.id],
    );
    expect(rows.map((row) => row.id)).toEqual([first.turn.id]);
    const [read] = await messages.findConversation(scope(), bot.id, 10);
    expect(read.attachments).toEqual([image.toMessageAttachment()]);
  });

  it('claims none of a message’s images when one is already taken', async () => {
    const bot = await create('Vision');
    const [kept, taken] = [await uploaded(bot), await uploaded(bot)];
    const earlier = sentWith(bot, [taken]);
    await turns.enqueue(earlier.turn, earlier.message, null);
    const later = sentWith(bot, [kept, taken]);

    expect(await turns.enqueue(later.turn, later.message, null)).toBe('attachments_taken');

    const [still] = await attachments.findManyForBot(organizationId, bot.id, [kept.id]);
    expect(still.messageId).toBeNull();
  });

  it('never claims an upload past the send window, which the sweep may be deleting', async () => {
    const bot = await create('Vision');
    const stale = await uploaded(bot);
    await dataSource.query(
      `UPDATE bot_attachment SET "createdAt" = now() - interval '23 hours 30 minutes' WHERE id = $1`,
      [stale.id],
    );
    const { turn, message } = sentWith(bot, [stale]);

    expect(await turns.enqueue(turn, message, null)).toBe('attachments_taken');
    const [still] = await attachments.findManyForBot(organizationId, bot.id, [stale.id]);
    expect(still.messageId).toBeNull();
  });

  it('never claims someone else’s upload, even to the same bot', async () => {
    const bot = await create('Vision');
    const theirs = await uploaded(bot);
    const other = randomUUID();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Bea', $2, 'Bea', 'Ruiz')`,
      [other, `${other}@example.com`],
    );
    await dataSource.query(`UPDATE bot_attachment SET "uploadedByUserId" = $1 WHERE id = $2`, [
      other,
      theirs.id,
    ]);
    const { turn, message } = sentWith(bot, [theirs]);

    expect(await turns.enqueue(turn, message, null)).toBe('attachments_taken');
  });

  it('frees a sent image when its chat is cleared or its bot deleted, for the sweep to delete', async () => {
    const cleared = await create('Cleared');
    const deleted = await create('Deleted');
    const images = [await uploaded(cleared), await uploaded(deleted)];
    for (const [bot, image] of [
      [cleared, images[0]],
      [deleted, images[1]],
    ] as const) {
      const { turn, message } = sentWith(bot, [image]);
      await turns.enqueue(turn, message, null);
    }
    // Clear history refuses while a turn is queued: end the cleared bot's.
    await dataSource.query(`UPDATE bot_turn SET status = 'completed' WHERE "botId" = $1`, [
      cleared.id,
    ]);
    expect(await turns.clearConversation(organizationId, cleared.id)).toBe('cleared');
    await bots.delete(deleted);

    const later = systemClock.now().add(Duration.minutes(1)).toDate();
    const unclaimed = await attachments.findUnclaimedBefore(later, 100);
    // Earlier specs leave unclaimed uploads of their own; this one's two must be among them.
    expect(unclaimed.items.map((image) => image.id)).toEqual(
      expect.arrayContaining(images.map((i) => i.id)),
    );
    expect(await attachments.deleteUnclaimed(images.map((image) => image.id))).toBe(2);
  });

  it('pages the sweep after its cursor, oldest first, ties on the same microsecond included', async () => {
    const bot = await create('Swept');
    const images = [await uploaded(bot), await uploaded(bot), await uploaded(bot)];
    const [newer, claimed] = [await uploaded(bot), await uploaded(bot)];
    const { turn, message } = sentWith(bot, [claimed]);
    await turns.enqueue(turn, message, null);
    // Far older than anything another spec leaves, so the page holds only these.
    const stamp = '2001-02-03 04:05:06.123456+00';
    await dataSource.query(
      `UPDATE bot_attachment SET "createdAt" = $2 WHERE id = ANY($1::uuid[])`,
      [[...images, claimed].map((image) => image.id), stamp],
    );
    await dataSource.query(`UPDATE bot_attachment SET "createdAt" = $2 WHERE id = $1`, [
      newer.id,
      '2001-02-03 04:05:07+00',
    ]);
    const cutoff = new Date('2001-02-03T04:05:07Z');
    const inOrder = images.map((image) => image.id).sort();

    const first = await attachments.findUnclaimedBefore(cutoff, 2);
    expect(first.items.map((image) => image.id)).toEqual(inOrder.slice(0, 2));
    expect(first.next).toEqual({ key: stamp, id: inOrder[1] });
    const second = await attachments.findUnclaimedBefore(cutoff, 2, first.next ?? undefined);
    expect(second.items.map((image) => image.id)).toEqual(inOrder.slice(2));
    expect(second.next).toBeNull();
    await attachments.deleteUnclaimed(inOrder);
  });
  it('claims for the bot’s message only the images it showed, never a person’s upload, and leaves the sidebar’s last words', async () => {
    const bot = await create('Shows');
    const { turn, message } = sent(bot, 'Show me a chart');
    await turns.enqueue(turn, message, null);
    const shown = BotAttachmentEntity.upload(
      {
        organizationId: bot.organizationId,
        botId: bot.id,
        uploadedByUserId: null,
        mimeType: 'image/png',
        sizeBytes: 2048,
        name: 'Revenue by quarter',
      },
      'png',
    );
    await attachments.insert(shown);
    const persons = await uploaded(bot);
    const reply = BotMessageEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      role: 'assistant',
      content: '',
      steps: [],
      position: 2,
      attachments: [shown.toMessageAttachment(), persons.toMessageAttachment()],
    });
    await messages.insert(reply);

    const claimed = await attachments.findForMessage(organizationId, reply.id);
    expect(claimed.map((image) => image.id)).toEqual([shown.id]);
    const [{ lastMessagePreview }]: { lastMessagePreview: string | null }[] =
      await dataSource.query(`SELECT "lastMessagePreview" FROM bot WHERE id = $1`, [bot.id]);
    expect(lastMessagePreview).toBe('Show me a chart');
  });

  // What breaks this: a reaction written with the other's value from a copy
  // read before the other was made, which takes that one back.
  it('keeps your reaction and the bot’s when both are made at once', async () => {
    const bot = await create('Reacting Bot');
    const yours = sent(bot, 'Ship it');
    await turns.enqueue(yours.turn, yours.message, null);
    const read = async () => (await messages.findOne(scope(), bot.id, yours.message.id)).unwrap();
    const [forYou, forTheBot] = [await read(), await read()];
    forYou.react('🙏');
    forTheBot.reactAsBot('👍');
    await messages.saveReaction(forYou);
    await messages.saveReaction(forTheBot);
    const both = await read();
    expect([both.reaction, both.botReaction]).toEqual(['🙏', '👍']);

    both.react(null);
    await messages.saveReaction(both);
    const after = await read();
    expect([after.reaction, after.botReaction]).toEqual([null, '👍']);
  });

  describe('subscriptions', () => {
    const SESSION = testId<SessionId>('7b1c4f9e-0000-4000-8000-0000000000aa');

    function watching(
      bot: BotEntity,
      overrides: Partial<Parameters<typeof BotSubscriptionEntity.subscribe>[0]> = {},
    ) {
      return BotSubscriptionEntity.subscribe({
        organizationId: bot.organizationId,
        botId: bot.id,
        sessionId: SESSION,
        originTurnId: null,
        purpose: 'research',
        until: 'task',
        watchedTurn: 1,
        credentialScopes: ['sessions:read'],
        timeZone: 'Europe/Madrid',
        known: null,
        ...overrides,
      });
    }

    /** Stores a watch that has room, as every one here but the cap's own cases does. */
    async function follow(subscription: BotSubscriptionEntity): Promise<BotSubscriptionEntity> {
      const stored = await subscriptions.subscribe(subscription, BOT_SUBSCRIPTIONS_PER_BOT);
      if (stored === 'full') throw new Error('the bot has no room for another watch');
      return stored;
    }

    // What breaks this: two watches at once at the cap's edge (tool calls run
    // side by side), each counting before the other's row is there, so both
    // are stored; or a watch the bot already has refused as one too many.
    it('stores one of the watches racing for the last place, and still takes one again when full', async () => {
      const bot = await create('Full watcher');
      const max = 2;
      const kept = await subscriptions.subscribe(watching(bot), max);
      const pull = BotSubscriptionEntity.subscribeToPullRequest({
        organizationId: bot.organizationId,
        botId: bot.id,
        pullRequest: { githubRepoId: '42', repository: 'acme-labs/app', number: 7 },
        originTurnId: null,
        purpose: null,
        credentialScopes: null,
        timeZone: null,
      });
      const sessions = Array.from({ length: 7 }, () => watching(bot, { sessionId: newId() }));
      // Connections open already, or the first watch is stored while the rest still connect.
      await Promise.all(sessions.map(() => dataSource.query('SELECT pg_sleep(0.05)')));
      const raced = await Promise.all(
        [pull, ...sessions].map((watch) => subscriptions.subscribe(watch, max)),
      );
      expect(raced.filter((stored) => stored !== 'full')).toHaveLength(1);
      expect(await subscriptions.findForBot(bot.organizationId, bot.id, 10)).toHaveLength(max);

      expect(await subscriptions.subscribe(watching(bot), max)).toMatchObject({
        id: (kept as BotSubscriptionEntity).id,
      });
      // Another bot's watches are not this one's.
      const other = await create('Other watcher');
      expect(await subscriptions.subscribe(watching(other), max)).not.toBe('full');
    });

    // What breaks this: the same number in another repository, or the same id
    // under another kind, taken for the watch the bot already has.
    it('counts a watch as new unless its kind and its subject are ones the bot follows', async () => {
      const bot = await create('Exact watcher');
      const pull = (githubRepoId: string, number: number) =>
        BotSubscriptionEntity.subscribeToPullRequest({
          organizationId: bot.organizationId,
          botId: bot.id,
          pullRequest: { githubRepoId, repository: 'acme-labs/app', number },
          originTurnId: null,
          purpose: null,
          credentialScopes: null,
          timeZone: null,
        });
      const project = BotSubscriptionEntity.subscribeToPlan({
        organizationId: bot.organizationId,
        botId: bot.id,
        scope: 'project',
        resourceId: SESSION,
        taskEvents: ['completed'],
        originTurnId: null,
        purpose: null,
        credentialScopes: null,
        timeZone: null,
      });
      await subscriptions.subscribe(watching(bot), 2);
      await subscriptions.subscribe(pull('42', 7), 2);
      for (const another of [pull('43', 7), pull('42', 8), project]) {
        expect(await subscriptions.subscribe(another, 2)).toBe('full');
      }
      expect(await subscriptions.subscribe(pull('42', 7), 2)).not.toBe('full');
    });

    // What breaks this: a stall check delivered at once, before the agent
    // had any time to start, or lost with a restart.
    it('stages the stall check on the outbox, held until its time', async () => {
      await dataSource.query(`DELETE FROM outbox_message WHERE topic = 'bot-stall-checks'`);
      const bot = await create('Stall');
      const stored = await follow(watching(bot));
      const at = systemClock.now().add(Duration.minutes(5)).toDate();
      await new OutboxBotStallChecksAdapter(new OutboxService(dataSource)).schedule(
        {
          subscriptionId: stored.id,
          botId: bot.id,
          sessionId: SESSION,
          turn: 1,
          check: 1,
          look: null,
        },
        at,
        'corr-1',
      );
      const rows: { eventName: string; payload: unknown; status: string; availableAt: Date }[] =
        await dataSource.query(
          `SELECT "eventName", payload, status, "availableAt" FROM outbox_message WHERE topic = 'bot-stall-checks'`,
        );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        eventName: 'check-stalled-session',
        payload: { subscriptionId: stored.id, turn: 1 },
        status: 'pending',
      });
      expect(new Date(rows[0].availableAt).getTime()).toBe(at.getTime());
    });

    it('holds one subscription per bot and session: a second subscribe keeps its id, wakes and newest state', async () => {
      const bot = await create('Watcher');
      const first = await follow(watching(bot));
      first.recordWake(1, 'requires_action');
      expect(await subscriptions.recordWake(first)).toBe(true);

      const again = await follow(
        watching(bot, { purpose: null, until: 'closed', watchedTurn: null }),
      );
      expect(again).toMatchObject({
        id: first.id,
        purpose: 'research',
        until: 'closed',
        watchedTurn: null,
        wakes: 1,
        lastTurn: 1,
        lastState: 'requires_action',
        credentialScopes: ['sessions:read'],
      });
      expect(await subscriptions.findIdsForSession(bot.organizationId, SESSION)).toEqual([
        first.id,
      ]);
      // Another workspace's event never reads this bot's subscription.
      expect(await subscriptions.findIdsForSession(await insertOrganization(), SESSION)).toEqual(
        [],
      );
    });

    // What breaks this: an input-needed wake recorded just before the task's
    // end, keeping a finished one-task subscription alive.
    it('records one of two racing wakes, and ends a subscription whatever was recorded since', async () => {
      const bot = await create('Racer');
      const stored = await follow(watching(bot));
      const a = (await subscriptions.findForWake(stored.id)).unwrap();
      const b = (await subscriptions.findForWake(stored.id)).unwrap();
      a.recordWake(1, 'requires_action');
      b.recordWake(1, 'completed');
      expect(await subscriptions.recordWake(a)).toBe(true);
      expect(await subscriptions.recordWake(b)).toBe(false);
      expect(await subscriptions.end(b)).toBe(true);
      expect(await subscriptions.end(a)).toBe(false);
      expect((await subscriptions.findForWake(stored.id)).isNone()).toBe(true);
    });

    // What breaks this: a second watch of one pull request holding two
    // rows (two wakes per event), a watch again resetting the wake limit, the
    // webhook's read finding another pull request's or another workspace's
    // bots, or a row that names a session and a pull request at once.
    it('holds one pull request subscription per bot, finds it by repository and number in its workspace, and keeps its subject whole', async () => {
      const bot = await create('PR watcher');
      const other = await create('PR watcher two');
      const pull = (overrides: { number?: number; purpose?: string | null; botId?: BotId } = {}) =>
        BotSubscriptionEntity.subscribeToPullRequest({
          organizationId: bot.organizationId,
          botId: overrides.botId ?? bot.id,
          pullRequest: {
            githubRepoId: '9007199254740993',
            repository: 'acme-labs/app',
            number: overrides.number ?? 128,
          },
          originTurnId: null,
          purpose: overrides.purpose === undefined ? 'land it' : overrides.purpose,
          credentialScopes: ['pulls:read'],
          timeZone: 'UTC',
        });
      const first = await follow(pull());
      expect(await subscriptions.claimWake(first.id, BOT_SUBSCRIPTION_WAKE_LIMIT)).toBe(1);
      const again = await follow(pull({ purpose: null }));
      expect(again).toMatchObject({
        id: first.id,
        resourceKind: 'pull_request',
        resourceId: null,
        // A bigint past 2^53 comes back exactly: it is a string end to end.
        pullRequest: { githubRepoId: '9007199254740993', repository: 'acme-labs/app', number: 128 },
        purpose: 'land it',
        wakes: 1,
      });
      // A session subscription of the same bot is a row of its own.
      await follow(watching(bot));
      const theirs = await follow(pull({ botId: other.id }));
      await follow(pull({ number: 129 }));

      expect(
        (
          await subscriptions.findIdsForPullRequest(bot.organizationId, '9007199254740993', 128)
        ).sort(),
      ).toEqual([first.id, theirs.id].sort());
      expect(
        await subscriptions.findIdsForPullRequest(
          await insertOrganization(),
          '9007199254740993',
          128,
        ),
      ).toEqual([]);
      expect(await subscriptions.findForBot(bot.organizationId, bot.id, 10)).toHaveLength(3);

      expect(
        await subscriptions.unsubscribePullRequest(bot.organizationId, bot.id, {
          githubRepoId: '9007199254740993',
          number: 128,
        }),
      ).toBe(true);
      expect(
        await subscriptions.findIdsForPullRequest(bot.organizationId, '9007199254740993', 128),
      ).toEqual([theirs.id]);

      await expect(
        dataSource.query(
          `UPDATE bot_subscription SET "resourceId" = gen_random_uuid() WHERE id = $1`,
          [theirs.id],
        ),
      ).rejects.toThrow(/CHK_bot_subscription_subject/);
      await expect(
        dataSource.query(`UPDATE bot_subscription SET "pullNumber" = NULL WHERE id = $1`, [
          theirs.id,
        ]),
      ).rejects.toThrow(/CHK_bot_subscription_subject/);
      // The webhook's read is served by an index partial on the kind.
      expect(
        (
          await dataSource.query(
            `SELECT indexdef FROM pg_indexes WHERE indexname = 'IDX_bot_subscription_pull_request'`,
          )
        )[0].indexdef,
      ).toContain(`WHERE (("resourceKind")::text = 'pull_request'::text)`);
    });

    // What breaks this: two events on one pull request,
    // delivered together, both reading the count before either writes it,
    // so a watch wakes its bot past the limit.
    it('takes one wake per event, never past the limit, even for events delivered together', async () => {
      const bot = await create('PR racer');
      const followed = await follow(
        BotSubscriptionEntity.subscribeToPullRequest({
          organizationId: bot.organizationId,
          botId: bot.id,
          pullRequest: { githubRepoId: '42', repository: 'acme-labs/app', number: 7 },
          originTurnId: null,
          purpose: null,
          credentialScopes: null,
          timeZone: null,
        }),
      );
      await dataSource.query(`UPDATE bot_subscription SET "wakes" = $2 WHERE id = $1`, [
        followed.id,
        BOT_SUBSCRIPTION_WAKE_LIMIT - 1,
      ]);
      const claims = await Promise.all([
        subscriptions.claimWake(followed.id, BOT_SUBSCRIPTION_WAKE_LIMIT),
        subscriptions.claimWake(followed.id, BOT_SUBSCRIPTION_WAKE_LIMIT),
      ]);
      expect(claims.sort()).toEqual([BOT_SUBSCRIPTION_WAKE_LIMIT, null]);
      // One that queued nothing gives its wake back.
      await subscriptions.releaseWake(followed.id);
      expect(await subscriptions.claimWake(followed.id, BOT_SUBSCRIPTION_WAKE_LIMIT)).toBe(
        BOT_SUBSCRIPTION_WAKE_LIMIT,
      );
    });

    // What breaks this: a project's subscription refused by the table's
    // checks, a change to a task not finding the bots that follow its
    // project or milestone, watching again resetting the count, or a
    // deleted milestone's subscriptions left behind.
    it('stores a project or milestone watch, finds it by either place, and ends a milestone one', async () => {
      const bot = await create('Plan watcher');
      const project = newId<ProjectId>();
      const milestone = randomUUID();
      const plan = (
        scope: 'project' | 'milestone',
        resourceId: string,
        taskEvents: PlanTaskEventKind[],
      ) =>
        BotSubscriptionEntity.subscribeToPlan({
          organizationId: bot.organizationId,
          botId: bot.id,
          scope,
          resourceId,
          taskEvents,
          originTurnId: null,
          purpose: null,
          credentialScopes: null,
          timeZone: null,
        });
      const onProject = await follow(plan('project', project, ['completed']));
      const onMilestone = await follow(plan('milestone', milestone, ['blocked']));
      expect(onProject.plan).toEqual({ scope: 'project', id: project, taskEvents: ['completed'] });
      await subscriptions.countWake(onProject.id);

      const again = await follow(plan('project', project, ['created', 'deleted']));
      expect(again).toMatchObject({ id: onProject.id, wakes: 1 });
      expect(again.taskEvents).toEqual(['created', 'deleted']);

      expect(
        (
          await subscriptions.findIdsForPlan(bot.organizationId, {
            projectIds: [project],
            milestoneIds: [milestone],
          })
        ).sort(),
      ).toEqual([onProject.id, onMilestone.id].sort());
      expect(
        await subscriptions.findIdsForPlan(bot.organizationId, {
          projectIds: [newId()],
          milestoneIds: [],
        }),
      ).toEqual([]);

      await expect(
        dataSource.query(`UPDATE bot_subscription SET "taskEvents" = '[]'::jsonb WHERE id = $1`, [
          onProject.id,
        ]),
      ).rejects.toThrow(/CHK_bot_subscription_subject/);

      expect(await subscriptions.endForMilestone(bot.organizationId, milestone)).toBe(1);
      expect(
        await subscriptions.unsubscribePlan(bot.organizationId, bot.id, 'project', project),
      ).toBe(true);
      expect(await subscriptions.findForBot(bot.organizationId, bot.id, 10)).toHaveLength(0);
    });

    it('names a terminal watch, answers the one it replaced, finds it by the watch, and keeps the newest count', async () => {
      const bot = await create('Pattern watcher');
      const stored = await follow(watching(bot));
      const first = randomUUID();
      const second = randomUUID();
      expect(
        await subscriptions.attachTerminalWatch(stored.id, { id: first, pattern: 'FAIL' }),
      ).toBeNull();
      expect(
        await subscriptions.attachTerminalWatch(stored.id, { id: second, pattern: 'PASS' }),
      ).toBe(first);
      expect((await subscriptions.findForTerminalWatch(first)).isNone()).toBe(true);

      const found = (await subscriptions.findForTerminalWatch(second)).unwrap();
      expect(found).toMatchObject({
        id: stored.id,
        terminalWatch: { id: second, pattern: 'PASS' },
        matches: 0,
      });
      found.recordMatch(4);
      expect(await subscriptions.recordWake(found)).toBe(true);
      // A second subscribe keeps the watch and what it counted.
      await follow(watching(bot, { until: 'closed', watchedTurn: null }));
      expect((await subscriptions.findForWake(stored.id)).unwrap()).toMatchObject({
        terminalWatch: { id: second, pattern: 'PASS' },
        matches: 4,
        wakes: 1,
      });
      await expect(
        dataSource.query(`UPDATE bot_subscription SET pattern = NULL WHERE id = $1`, [stored.id]),
      ).rejects.toThrow(/CHK_bot_subscription_pattern/);
    });

    it('refuses what the table does not hold, goes with its bot, and outlives a cleared chat', async () => {
      const bot = await create('Cascade');
      await expect(
        dataSource.query(
          `INSERT INTO bot_subscription ("organizationId", "botId", "resourceKind", "resourceId", "until") VALUES ($1, $2, 'session', $3, 'task')`,
          [bot.organizationId, bot.id, SESSION],
        ),
      ).rejects.toMatchObject({ constraint: 'CHK_bot_subscription_watched_turn' });

      const { turn, message } = sent(bot, 'Research this');
      await turns.enqueue(turn, message, null);
      const stored = await follow(watching(bot, { originTurnId: turn.id }));
      expect(await turns.clearConversation(bot.organizationId, bot.id)).toBe('busy');
      await dataSource.query(`UPDATE bot_turn SET status = 'completed' WHERE id = $1`, [turn.id]);
      expect(await turns.clearConversation(bot.organizationId, bot.id)).toBe('cleared');
      expect((await subscriptions.findForWake(stored.id)).unwrap()).toMatchObject({
        originTurnId: null,
      });

      await dataSource.query(`DELETE FROM bot WHERE id = $1`, [bot.id]);
      expect((await subscriptions.findForWake(stored.id)).isNone()).toBe(true);
    });

    // What breaks this: the same session news, delivered again after the API
    // restarted, telling the person twice.
    it('queues one turn per task and state, however often and by whichever process the wake is built', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Wakes');
      const stored = await follow(watching(bot));
      const news: SessionWake = {
        subscriptionId: stored.id,
        sessionId: SESSION,
        sessionName: 'Research',
        purpose: 'research',
        ends: true,
        cause: {
          kind: 'state',
          task: {
            seq: 1,
            state: 'completed',
            prompt: 'Research',
            result: 'Done',
            failureDetail: null,
          },
          state: 'completed',
          silentPattern: null,
        },
      };
      const props = {
        organizationId: bot.organizationId,
        botId: bot.id,
        requestedByUserId: userId,
        provider: 'glm' as const,
        model: 'glm-5.3',
        effort: null,
      };
      const first = sessionWakeTurn(props, news);
      const redelivered = sessionWakeTurn(props, news);
      expect(await turns.enqueueOnce(first.turn, first.opening, null, null)).toEqual({
        outcome: 'staged',
        turnId: first.turn.id,
      });
      expect(await turns.enqueueOnce(redelivered.turn, redelivered.opening, null, null)).toEqual({
        outcome: 'existing',
        turnId: first.turn.id,
      });
      expect(await stagedTurns()).toEqual([first.turn.id]);
      const opening = (await messages.findOpening(bot.organizationId, first.turn.id)).unwrap();
      expect(opening.event).toEqual({
        kind: 'session',
        subscriptionId: stored.id,
        sessionId: SESSION,
        sessionName: 'Research',
        turn: 1,
        state: 'completed',
      });
      const [row]: { origin: string }[] = await dataSource.query(
        `SELECT origin FROM bot_turn WHERE id = $1`,
        [first.turn.id],
      );
      expect(row.origin).toBe('subscription');
    });
  });
  // What breaks this: two goals for one bot; two ends at once both storing a
  // continuation (two would run); an ended goal ending again with a second
  // line; a turn's end owing the goal's job when the bot has no goal, or not
  // owing it when the goal was set in that very turn.
  // What breaks this: a turn's cache tokens lost on the way to the row; a
  // queued turn that never ran counted; a sum read as a string; what a goal
  // review spent missing from /usage, or outliving the chat it was for.
  describe('usage (/usage)', () => {
    it('sums the turns that ran by model, and the calls outside them by purpose', async () => {
      const bot = await create('Spender');
      const ran = await runningTurn(bot);
      ran.end(
        'completed',
        Time.fromDate(ran.startedAt ?? new Date())
          .add(Duration.seconds(2))
          .toDate(),
        {
          inputTokens: 1_000,
          outputTokens: 40,
          cacheReadTokens: 800,
          cacheWriteTokens: 100,
        },
      );
      expect(await turns.finish(ran, null)).toBe(true);
      const waiting = sent(bot, 'Not yet');
      await turns.enqueue(waiting.turn, waiting.message, null);
      const call = {
        organizationId: bot.organizationId,
        botId: bot.id,
        provider: 'glm' as const,
        model: 'glm-5.3',
        inputTokens: 300,
        outputTokens: 5,
        cacheReadTokens: 200,
        cacheWriteTokens: 0,
      };
      await usage.recordCall({ ...call, purpose: 'goal_review' });
      await usage.recordCall({ ...call, purpose: 'goal_review' });
      await usage.recordCall({ ...call, purpose: 'summary' });

      const found = await usage.findForBot(bot.organizationId, bot.id);
      expect(found).toMatchObject({ turns: 1, activeMs: 2_000 });
      expect(found.since).not.toBeNull();
      expect(found.models).toEqual([
        {
          provider: ran.provider,
          model: ran.model,
          turns: 1,
          inputTokens: 1_000,
          outputTokens: 40,
          cacheReadTokens: 800,
          cacheWriteTokens: 100,
        },
      ]);
      expect(found.background).toEqual([
        {
          purpose: 'goal_review',
          calls: 2,
          inputTokens: 600,
          outputTokens: 10,
          cacheReadTokens: 400,
          cacheWriteTokens: 0,
        },
        {
          purpose: 'summary',
          calls: 1,
          inputTokens: 300,
          outputTokens: 5,
          cacheReadTokens: 200,
          cacheWriteTokens: 0,
        },
      ]);
    });

    it('starts again with the chat: clearing the conversation clears what it spent', async () => {
      const bot = await create('Fresh');
      const ran = await runningTurn(bot);
      ran.end('completed', new Date(), { inputTokens: 10, outputTokens: 1 });
      await turns.finish(ran, null);
      await usage.recordCall({
        organizationId: bot.organizationId,
        botId: bot.id,
        purpose: 'summary',
        provider: 'glm',
        model: 'glm-5.3',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      });
      expect(await turns.clearConversation(bot.organizationId, bot.id)).toBe('cleared');
      expect(await usage.findForBot(bot.organizationId, bot.id)).toEqual({
        since: null,
        turns: 0,
        activeMs: 0,
        models: [],
        background: [],
      });
    });
  });

  describe('goals', () => {
    function goalFor(bot: BotEntity, originTurnId: string, objective = 'Ship it') {
      return BotGoalEntity.set({
        organizationId: bot.organizationId,
        botId: bot.id,
        originTurnId,
        objective,
        tokenBudget: null,
        credentialScopes: ['bots:read'],
        timeZone: 'Europe/Madrid',
      });
    }

    it('holds one goal per bot: setting another replaces it and answers the old one', async () => {
      const bot = await create('Goalie');
      const turn = await runningTurn(bot);
      const first = goalFor(bot, turn.id, 'Triage the bugs');
      expect(await goals.set(first)).toBeNull();
      const replaced = await goals.set(goalFor(bot, turn.id, 'Ship it'));
      expect(replaced).toMatchObject({ id: first.id, objective: 'Triage the bugs' });
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap()).toMatchObject({
        objective: 'Ship it',
        continuations: 0,
        credentialScopes: ['bots:read'],
      });
    });

    // What breaks this: a turn still working when the person ran /goal putting
    // its own goal in place of theirs; or the same turn, once it has taken the
    // person's next message, refused what they asked for in it.
    it('leaves a goal set since the turn last heard from the person, until it hears from them', async () => {
      const bot = await create('Newer');
      const working = await runningTurn(bot);
      const yours = sent(bot, '/goal Ship it');
      const goal = goalFor(bot, yours.turn.id, 'Ship it');
      await turns.enqueueWithGoal(yours.turn, yours.message, goal, null);

      // The bot's own words in it are not the person's.
      await messages.insert(
        BotMessageEntity.createNew({
          ...yours.message.getProps(),
          turnId: working.id,
          role: 'assistant',
          position: 5,
        }),
      );
      expect(await goals.set(goalFor(bot, working.id, 'Triage the bugs'))).toBe('newer');
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap()).toMatchObject({
        id: goal.id,
      });

      const next = sent(bot, 'Drop that, triage the bugs', { steer: true });
      await turns.enqueue(next.turn, next.message, null);
      const taken = await turns.takeSteers(working, (waiting) => waiting.id === next.turn.id);
      expect(taken).toHaveLength(1);
      expect(await goals.set(goalFor(bot, working.id, 'Triage the bugs'))).toMatchObject({
        id: goal.id,
      });
    });

    // What breaks this: a turn weighed by when it began, or a goal by when it was stored.
    it('keeps a /goal from the message that was waiting before it, and lets a "stop" reach the goal the bot set meanwhile', async () => {
      const bot = await create('Waiting');
      const working = await runningTurn(bot);
      const waiting = sent(bot, 'Drop this goal');
      await turns.enqueue(waiting.turn, waiting.message, null);

      await messages.insert(
        BotMessageEntity.createNew({
          ...waiting.message.getProps(),
          turnId: working.id,
          role: 'assistant',
          position: 5,
        }),
      );
      const own = goalFor(bot, working.id, 'Triage the bugs');
      await goals.set(own);
      const stops = (await goals.findCaller(own, waiting.turn.id)).unwrap();
      expect(mayActOnGoal(own, stops)).toBe(true);

      const yours = sent(bot, '/goal Ship it');
      const goal = goalFor(bot, yours.turn.id, 'Ship it');
      await turns.enqueueWithGoal(yours.turn, yours.message, goal, null);
      await dataSource.query(`UPDATE bot_turn SET "startedAt" = now() WHERE id = $1`, [
        waiting.turn.id,
      ]);
      expect(await goals.set(goalFor(bot, waiting.turn.id, 'Nothing'))).toBe('newer');
    });

    // What breaks this: a steer dated as of its take, or of its place in the chat, so
    // what was said about the old goal counts as said after the new one.
    it('weighs a steer by when it was said, whether a turn takes it before or after the /goal', async () => {
      for (const takenFirst of [true, false]) {
        const bot = await create(`Steered ${takenFirst}`);
        const working = await runningTurn(bot);
        const before = sent(bot, 'Drop this goal', { steer: true });
        await turns.enqueue(before.turn, before.message, null);
        const take = () => turns.takeSteers(working, () => true);
        if (takenFirst) expect(await take()).toHaveLength(1);
        const yours = sent(bot, '/goal Ship it');
        const goal = goalFor(bot, yours.turn.id, 'Ship it');
        await turns.enqueueWithGoal(yours.turn, yours.message, goal, null);
        if (!takenFirst) expect(await take()).toHaveLength(1);
        await messages.placeSteer(
          working,
          { messageId: before.message.id, position: 3 },
          new Date(),
        );
        expect(await goals.set(goalFor(bot, working.id, 'Nothing'))).toBe('newer');

        const since = sent(bot, 'Drop this one too', { steer: true });
        await turns.enqueue(since.turn, since.message, null);
        await take();
        const caller = (await goals.findCaller(goal, working.id)).unwrap();
        expect(mayActOnGoal(goal, caller)).toBe(true);
      }
    });

    it('dates a goal by when what asked its turn for it was said, and by nothing said after', async () => {
      const bot = await create('Dated');
      const working = await runningTurn(bot);
      const queue = async (text: string, options = {}) => {
        const { turn, message } = sent(bot, text, options);
        await turns.enqueue(turn, message, null);
        return turn;
      };
      const older = await queue('Drop this goal');
      await queue('Your goal is to ship it', { steer: true });
      const newer = await queue('No, drop that');
      await turns.takeSteers(working, () => true);
      // Said before the goal is set, read after it.
      await queue('Use staging', { steer: true });
      const goal = goalFor(bot, working.id, 'Ship it');
      await goals.set(goal);
      await turns.takeSteers(working, () => true);

      const may = async (turn: BotTurnEntity) =>
        mayActOnGoal(goal, (await goals.findCaller(goal, turn.id)).unwrap());
      expect(await may(older)).toBe(false);
      expect(await may(newer)).toBe(true);
    });

    // What breaks this: a goal set by a turn nobody wrote to (a routine's, a wake's)
    // dated by nothing, so every older turn may act on it.
    it('dates a goal by its turn when the person said nothing in it', async () => {
      const bot = await create('Wordless');
      const older = await runningTurn(bot);
      const wake = sent(bot, 'x');
      await turns.enqueue(wake.turn, wake.message, null);
      await dataSource.query(`DELETE FROM bot_message WHERE id = $1`, [wake.message.id]);
      const goal = goalFor(bot, wake.turn.id);
      await goals.set(goal);
      const caller = (await goals.findCaller(goal, older.id)).unwrap();
      expect(caller.goalAskedAt).toBeInstanceOf(Date);
      expect(mayActOnGoal(goal, caller)).toBe(false);
    });

    // What breaks this: a turn's set_goal that does not take the bot's lock, so two
    // first goals meet on the unique key and one write fails.
    it('leaves the /goal standing when a turn sets one at the same moment', async () => {
      const bot = await create('At once');
      const working = await runningTurn(bot);
      const yours = sent(bot, '/goal Ship it');
      const goal = goalFor(bot, yours.turn.id, 'Ship it');
      const writes: Promise<unknown>[] = [];
      const waiting = (count: number) =>
        vi.waitFor(async () => expect(await sessionsWaitingForALock(dataSource)).toBe(count));
      await dataSource.transaction(async (manager) => {
        await manager.query(`SELECT 1 FROM bot WHERE id = $1 FOR NO KEY UPDATE`, [bot.id]);
        writes.push(turns.enqueueWithGoal(yours.turn, yours.message, goal, null));
        await waiting(1);
        writes.push(goals.set(goalFor(bot, working.id, 'Triage the bugs')));
        await waiting(2);
      });
      expect((await Promise.all(writes))[1]).toBe('newer');
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap()).toMatchObject({
        id: goal.id,
      });
    });

    it('answers a goal tool’s turn only within its workspace', async () => {
      const bot = await create('Caller');
      const turn = await runningTurn(bot);
      const goal = goalFor(bot, turn.id);
      await goals.set(goal);
      expect((await goals.findCaller(goal, turn.id)).unwrap()).toMatchObject({ id: turn.id });

      const elsewhere = await create('Elsewhere', { organization: await insertOrganization() });
      const theirs = await runningTurn(elsewhere);
      expect((await goals.findCaller(goal, theirs.id)).isNone()).toBe(true);
      vi.spyOn(goal, 'organizationId', 'get').mockReturnValue(elsewhere.organizationId);
      expect((await goals.findCaller(goal, turn.id)).isNone()).toBe(true);
    });

    // What breaks this: a /goal's turn queued in one transaction and its goal
    // set in another, so a fast worker (or a crash between them) runs and
    // ends the turn with no goal, and the goal set after is never reviewed.
    it('sets a /goal’s goal in the transaction that queues its turn, replacing the one there was', async () => {
      const bot = await create('Setter');
      const earlier = await runningTurn(bot);
      const old = goalFor(bot, earlier.id, 'Triage the bugs');
      await goals.set(old);
      const yours = sent(bot, '/goal Ship it');
      const goal = goalFor(bot, yours.turn.id, 'Ship it');
      const { outcome, replaced } = await turns.enqueueWithGoal(
        yours.turn,
        yours.message,
        goal,
        null,
      );
      expect(outcome).toBe('waiting');
      expect(replaced).toMatchObject({ id: old.id });
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap()).toMatchObject({
        id: goal.id,
        originTurnId: yours.turn.id,
      });
    });

    it('sets no goal when the /goal’s bot is gone', async () => {
      const bot = await create('Gone');
      const yours = sent(bot, '/goal Ship it');
      await dataSource.query(`DELETE FROM bot WHERE id = $1`, [bot.id]);
      const goal = goalFor(bot, yours.turn.id);
      expect(await turns.enqueueWithGoal(yours.turn, yours.message, goal, null)).toEqual({
        outcome: 'missing',
        replaced: null,
      });
      const left: unknown[] = await dataSource.query(`SELECT 1 FROM bot_goal WHERE id = $1`, [
        goal.id,
      ]);
      expect(left).toEqual([]);
    });

    function continuation(bot: BotEntity, goal: BotGoalEntity) {
      return goalContinuationTurn(
        {
          organizationId: bot.organizationId,
          botId: bot.id,
          requestedByUserId: userId,
          provider: 'glm',
          model: 'glm-5.3',
          effort: null,
        },
        goal,
        goal.advance(),
        null,
      );
    }

    // What breaks this: goal turns, which may now run for hours, taking the
    // worker slots a person's message waits on, so a bot stops answering
    // anyone while other bots work through their goals.
    it('runs a goal’s continuation on the background queue and a person’s message on the turns queue', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Laned');
      const setter = sent(bot, 'Set a goal');
      expect(await turns.enqueue(setter.turn, setter.message, null)).toBe('staged');
      const running = (await turns.findForRun(setter.turn.id)).unwrap();
      running.start(new Date());
      expect(await turns.claim(running)).toBe('claimed');
      await goals.set(goalFor(bot, running.id));
      running.end('completed', new Date());
      expect(await turns.finish(running, null)).toBe(true);

      const loaded = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      const next = continuation(bot, loaded);
      expect(await turns.enqueueContinuation(next.turn, next.opening, null, loaded)).toBe('staged');
      const runs: { topic: string; payload: { turnId: string } }[] = await dataSource.query(
        `SELECT topic, payload FROM outbox_message WHERE "eventName" = 'run-bot-turn' ORDER BY "createdAt"`,
      );
      expect(runs).toEqual([
        { topic: 'bot-turns', payload: { turnId: setter.turn.id } },
        { topic: 'bot-background-turns', payload: { turnId: next.turn.id } },
      ]);
    });

    // What breaks this: a count stored apart from its turn, so a process that
    // dies between the two leaves a goal counted with nothing queued, or two
    // ends racing both queue a continuation.
    it('queues a continuation and claims its count together, once when two ends race', async () => {
      const bot = await create('Racer');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const [a, b] = await Promise.all([
        goals.findForBot(bot.organizationId, bot.id),
        goals.findForBot(bot.organizationId, bot.id),
      ]);
      const first = continuation(bot, a.unwrap());
      const second = continuation(bot, b.unwrap());
      const outcomes = await Promise.all([
        turns.enqueueContinuation(first.turn, first.opening, null, a.unwrap()),
        turns.enqueueContinuation(second.turn, second.opening, null, b.unwrap()),
      ]);
      // Both carry the key of continuation 1: one queues it, the other finds it.
      expect(outcomes.sort()).toEqual(['existing', 'waiting']);
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().continuations).toBe(1);
      const queued: unknown[] = await dataSource.query(
        `SELECT 1 FROM bot_turn WHERE "botId" = $1 AND origin = 'goal'`,
        [bot.id],
      );
      expect(queued).toHaveLength(1);
    });

    // What breaks this: a Stop deleting the goal while its continuation is
    // being queued, and the continuation queued after the Stop returned.
    it('queues nothing for a goal stopped before its continuation was claimed', async () => {
      const bot = await create('Stopped');
      const turn = await runningTurn(bot);
      const goal = goalFor(bot, turn.id);
      await goals.set(goal);
      const loaded = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      await goals.end(goal, 'met', null);
      const next = continuation(bot, loaded);
      expect(await turns.enqueueContinuation(next.turn, next.opening, null, loaded)).toBe('lost');
      const queued: unknown[] = await dataSource.query(
        `SELECT 1 FROM bot_turn WHERE "botId" = $1 AND origin = 'goal'`,
        [bot.id],
      );
      expect(queued).toEqual([]);
    });

    // What breaks this: a pause and a continuation racing, so a paused goal
    // runs on, or a resumed one is claimed as if it still ran; a pause that
    // loses its spend, so the budget never comes.
    it('pauses once with its line and spend, queues nothing while paused, and resumes with its line', async () => {
      const bot = await create('Pauser');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const [a, b] = await Promise.all([
        goals.findForBot(bot.organizationId, bot.id),
        goals.findForBot(bot.organizationId, bot.id),
      ]);
      const pausing = a.unwrap();
      expect(
        await goals.countTurnSpend(pausing, {
          id: turn.id,
          tokens: 1_234_567_890_123,
          calledTools: false,
        }),
      ).toBe(true);
      pausing.pause('no_progress', null, new Date());
      expect(await goals.pause(pausing, goalPauseLine(pausing, 'paused'))).toBe(true);
      const again = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(again.paused?.reason).toBe('no_progress');
      expect(again.tokensUsed).toBe(1_234_567_890_123);
      expect(again.idleTurns).toBe(1);
      again.pause('failed', null, new Date());
      expect(await goals.pause(again, goalPauseLine(again, 'paused'))).toBe(false);

      // The continuation loaded before the pause loses to it.
      const stale = continuation(bot, b.unwrap());
      expect(await turns.enqueueContinuation(stale.turn, stale.opening, null, b.unwrap())).toBe(
        'lost',
      );

      const resuming = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      resuming.resume();
      const next = continuation(bot, resuming);
      const line = goalPauseLine(resuming, 'resumed');
      expect(await turns.enqueueContinuation(next.turn, next.opening, null, resuming, line)).toBe(
        'waiting',
      );
      const resumed = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(resumed.paused).toBeNull();
      expect(resumed.continuations).toBe(1);
      const lines: { activity: string }[] = await dataSource.query(
        `SELECT event->>'activity' AS activity FROM bot_message
          WHERE "botId" = $1 AND event->>'kind' = 'goal' AND "turnId" IS NULL ORDER BY "createdAt"`,
        [bot.id],
      );
      expect(lines.map((row) => row.activity)).toEqual(['paused', 'resumed']);
    });

    // What breaks this: a turn's end run twice (a worker that died mid-job,
    // a redelivery), or twice at once, counting the turn twice; or a turn's
    // idleness not reset by one that called a tool.
    it('counts each turn’s spend once, however often or concurrently its end runs', async () => {
      const bot = await create('Spender');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const goal = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      const spend = { id: turn.id, tokens: 5_000, calledTools: false };
      const results = await Promise.all([
        goals.countTurnSpend(goal, spend),
        goals.countTurnSpend(goal, spend),
      ]);
      expect(results.sort()).toEqual([false, true]);
      expect(await goals.countTurnSpend(goal, spend)).toBe(false);
      const counted = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(counted.tokensUsed).toBe(5_000);
      expect(counted.idleTurns).toBe(1);

      turn.end('completed', new Date());
      expect(await turns.finish(turn, null)).toBe(true);
      const next = await runningTurn(bot);
      expect(await goals.countTurnSpend(goal, { id: next.id, tokens: 1, calledTools: true })).toBe(
        true,
      );
      const working = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(working.tokensUsed).toBe(5_001);
      expect(working.idleTurns).toBe(0);
    });

    // What breaks this: a write to the goal between a turn and its end's count
    // (the bot's blocked pause, a claim, a hold, the owner's Resume, another
    // turn's pause) dropping the count, or a write from a copy loaded before
    // the count putting the old figure back. Each was a lost turn before.
    it('keeps a turn’s count whatever writes the goal saw before and after it', async () => {
      const bot = await create('Busy');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const stale = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      stale.pause('blocked', 'I need the key', new Date());
      expect(await goals.pause(stale, goalPauseLine(stale, 'paused'))).toBe(true);

      const loaded = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(
        await goals.countTurnSpend(loaded, { id: turn.id, tokens: 5_000, calledTools: true }),
      ).toBe(true);
      // The owner resumes from a copy loaded before the count: the count stays.
      loaded.resume();
      const resume = continuation(bot, loaded);
      const line = goalPauseLine(loaded, 'resumed');
      expect(
        await turns.enqueueContinuation(resume.turn, resume.opening, null, loaded, line),
      ).not.toBe('lost');
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().tokensUsed).toBe(5_000);
    });

    it('stores the bot’s claim that the goal is met', async () => {
      const bot = await create('Claimer');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const loaded = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      loaded.claimMet('pnpm test exits 0');
      expect(await goals.claim(loaded)).toBe(true);
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().claim).toBe(
        'pnpm test exits 0',
      );
    });

    it('ends once, with its line outside any turn, and a second end writes nothing', async () => {
      const bot = await create('Ender');
      const turn = await runningTurn(bot);
      const goal = goalFor(bot, turn.id);
      await goals.set(goal);
      expect(await goals.end(goal, 'cleared', goalEndLine(goal, 'cleared', null))).toBe(true);
      expect(await goals.end(goal, 'cleared', goalEndLine(goal, 'cleared', null))).toBe(false);
      const lines: { turnId: string | null }[] = await dataSource.query(
        `SELECT "turnId" FROM bot_message WHERE "botId" = $1 AND event->>'kind' = 'goal'`,
        [bot.id],
      );
      expect(lines).toEqual([{ turnId: null }]);
      expect((await goals.findForBot(bot.organizationId, bot.id)).isNone()).toBe(true);
    });

    it('stages the goal’s job when one of its turns ends, and none for any other turn', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const withGoal = await create('Driven');
      const without = await create('Idle');
      const driven = await runningTurn(withGoal);
      const idle = await runningTurn(without);
      // Set in the very turn that is ending: the end's transaction sees it.
      await goals.set(goalFor(withGoal, driven.id));
      for (const turn of [driven, idle]) {
        turn.end('completed', new Date());
        expect(await turns.finish(turn, null)).toBe(true);
      }
      // A later turn of the same bot that is not the goal's owes it nothing.
      const other = await runningTurn(withGoal);
      other.end('completed', new Date());
      expect(await turns.finish(other, null)).toBe(true);
      const jobs: { payload: { turnId: string } }[] = await dataSource.query(
        `SELECT payload FROM outbox_message WHERE topic = 'bot-turns' AND "eventName" = 'continue-bot-goal'`,
      );
      expect(jobs.map((job) => job.payload.turnId)).toEqual([driven.id]);
    });

    // What breaks this: a goal held for a rate limit that the chat cannot see,
    // so its banner looks stalled, or a wait left on the goal after its next
    // continuation was queued, so the banner says it waits while it works.
    it('holds the goal’s decision until a rate limit ends, says it waits, and forgets the wait once it goes on', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Patient');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const resetAt = systemClock.now().add(Duration.minutes(1)).toDate();
      turn.end('completed', new Date(), { limited: { system: 'Gmail', resetAt } });
      expect(await turns.finish(turn, null)).toBe(true);

      const held = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(held.waiting).toEqual({ system: 'Gmail', resetAt });
      const [job]: { availableAt: Date }[] = await dataSource.query(
        `SELECT "availableAt" FROM outbox_message WHERE topic = 'bot-turns' AND "eventName" = 'continue-bot-goal'`,
      );
      expect(job?.availableAt).toEqual(resetAt);

      const next = continuation(bot, held);
      expect(await turns.enqueueContinuation(next.turn, next.opening, null, held)).toBe('staged');
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().waiting).toBeNull();
    });

    // What breaks this: a goal whose turn its model provider refused for a
    // limit with a known end paused for the person instead of waiting it out.
    it('holds the goal’s decision until the provider’s limit ends when the provider refused the turn', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Throttled');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const resetAt = systemClock.now().add(Duration.minutes(2)).toDate();
      turn.end('failed', new Date(), {
        error: 'rate limited',
        failure: 'rate_limit',
        limited: { system: 'GLM', resetAt },
      });
      expect(await turns.finish(turn, null)).toBe(true);

      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().waiting).toEqual({
        system: 'GLM',
        resetAt,
      });
      const [job]: { availableAt: Date }[] = await dataSource.query(
        `SELECT "availableAt" FROM outbox_message WHERE topic = 'bot-turns' AND "eventName" = 'continue-bot-goal'`,
      );
      expect(job?.availableAt).toEqual(resetAt);
    });

    // What breaks this: a goal the bot paused as blocked mid-turn marked as
    // waiting by that turn's end on a rate limit: a paused goal waits on nothing.
    it('leaves a goal paused mid-turn unheld by its turn’s rate limit', async () => {
      const bot = await create('Blocked');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const pausing = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      pausing.pause('blocked', 'I need the key', new Date());
      expect(await goals.pause(pausing, goalPauseLine(pausing, 'paused'))).toBe(true);
      turn.end('completed', new Date(), {
        limited: { system: 'Gmail', resetAt: systemClock.now().add(Duration.minutes(1)).toDate() },
      });
      expect(await turns.finish(turn, null)).toBe(true);
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().waiting).toBeNull();
    });

    // What breaks this: the bot saying blocked, then met, in one turn, its
    // claim stored on the paused goal for a reviewer that never runs.
    it('takes no claim on a paused goal', async () => {
      const bot = await create('Changed mind');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      const pausing = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      pausing.pause('blocked', 'I need the key', new Date());
      expect(await goals.pause(pausing, goalPauseLine(pausing, 'paused'))).toBe(true);
      const claiming = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      claiming.claimMet('Found a workaround');
      expect(await goals.claim(claiming)).toBe(false);
      expect((await goals.findForBot(bot.organizationId, bot.id)).unwrap().claim).toBeNull();
    });

    // What breaks this: a goal replaced while the old one's continuation ran,
    // marked as waiting by that continuation's limit, though nothing holds it.
    it('marks only the ended turn’s own goal as waiting, never one set in its place', async () => {
      const bot = await create('Replaced');
      const setter = await runningTurn(bot);
      const old = goalFor(bot, setter.id, 'Old goal');
      await goals.set(old);
      setter.end('completed', new Date());
      expect(await turns.finish(setter, null)).toBe(true);
      const loaded = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      const next = continuation(bot, loaded);
      expect(await turns.enqueueContinuation(next.turn, next.opening, null, loaded)).toBe('staged');
      const running = (await turns.findForRun(next.turn.id)).unwrap();
      running.start(new Date());
      expect(await turns.claim(running)).toBe('claimed');
      // The person sets a new goal while the old one's continuation runs.
      const yours = sent(bot, '/goal New goal');
      await turns.enqueue(yours.turn, yours.message, null);
      await goals.set(goalFor(bot, yours.turn.id, 'New goal'));

      running.end('completed', new Date(), {
        limited: { system: 'Gmail', resetAt: systemClock.now().add(Duration.minutes(1)).toDate() },
      });
      expect(await turns.finish(running, null)).toBe(true);
      const current = (await goals.findForBot(bot.organizationId, bot.id)).unwrap();
      expect(current.objective).toBe('New goal');
      expect(current.waiting).toBeNull();
    });

    it('goes with the chat: clearing the conversation deletes the goal its turn set', async () => {
      const bot = await create('Forgetful');
      const turn = await runningTurn(bot);
      await goals.set(goalFor(bot, turn.id));
      turn.end('completed', new Date());
      await turns.finish(turn, null);
      expect(await turns.clearConversation(bot.organizationId, bot.id)).toBe('cleared');
      expect((await goals.findForBot(bot.organizationId, bot.id)).isNone()).toBe(true);
    });
  });
  describe('loops (/loop)', () => {
    function loopFor(bot: BotEntity, originTurnId: string, intervalMinutes: number | null = 5) {
      return BotLoopEntity.set(
        {
          organizationId: bot.organizationId,
          botId: bot.id,
          originTurnId,
          prompt: 'check the deploy',
          intervalMinutes,
          credentialScopes: ['bots:read'],
          timeZone: 'Europe/Madrid',
        },
        new Date(),
      );
    }

    async function loopJobs(): Promise<{ payload: { loopId: string; run: number; at: string } }[]> {
      return dataSource.query(
        `SELECT payload FROM outbox_message WHERE topic = 'bot-turns' AND "eventName" = 'run-bot-loop' ORDER BY "createdAt", id`,
      );
    }

    function run(bot: BotEntity, loop: BotLoopEntity) {
      return loopRunTurn(
        {
          organizationId: bot.organizationId,
          botId: bot.id,
          requestedByUserId: userId,
          provider: 'glm',
          model: 'glm-5.3',
          effort: null,
        },
        loop,
        loop.runs + 1,
      );
    }

    /** The loop as a run's job reads it, and the run queued for it once its first run has ended. */
    async function setWithEndedFirstRun(bot: BotEntity, intervalMinutes: number | null = 5) {
      const yours = sent(bot, '/loop 5m check the deploy');
      const loop = loopFor(bot, yours.turn.id, intervalMinutes);
      await turns.enqueueWithLoop(yours.turn, yours.message, loop, null);
      const first = (await turns.findForRun(yours.turn.id)).unwrap();
      expect(await turns.claim(first)).toBe('claimed');
      first.end('completed', new Date());
      await turns.finish(first, null);
      return (await loops.findForRun(loop.id)).unwrap();
    }

    // What breaks this: a /loop's turn queued in one transaction and its loop
    // set (or its first run's job staged) in another, so a crash between them
    // leaves a loop with no run ever due.
    it('sets a /loop’s loop with its turn and stages its first run, replacing the one there was', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Looper');
      const before = sent(bot, '/loop watch PR 42');
      const old = loopFor(bot, before.turn.id, null);
      await turns.enqueueWithLoop(before.turn, before.message, old, null);
      const yours = sent(bot, '/loop 5m check the deploy');
      const loop = loopFor(bot, yours.turn.id);
      const { outcome, replaced } = await turns.enqueueWithLoop(
        yours.turn,
        yours.message,
        loop,
        null,
      );
      expect(outcome).toBe('waiting');
      expect(replaced).toMatchObject({ id: old.id });
      expect((await loops.findForBot(bot.organizationId, bot.id)).unwrap()).toMatchObject({
        id: loop.id,
        originTurnId: yours.turn.id,
        intervalMinutes: 5,
      });
      const jobs = await loopJobs();
      expect(jobs.map((job) => job.payload)).toContainEqual({
        loopId: loop.id,
        run: 1,
        at: loop.nextRunAt?.toISOString(),
      });
    });

    // What breaks this: a run's job delivered twice (or two replicas) both
    // queuing the run, or the count claimed apart from the turn.
    it('queues a run and claims its count and next run together, once when two jobs race', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Racer');
      const loaded = await setWithEndedFirstRun(bot);
      const [a, b] = await Promise.all([loops.findForRun(loaded.id), loops.findForRun(loaded.id)]);
      const next = systemClock.now().add(Duration.minutes(5)).toDate();
      const whenBusy = next;
      const first = run(bot, a.unwrap());
      const second = run(bot, b.unwrap());
      const outcomes = await Promise.all([
        turns.enqueueLoopRun(first.turn, first.opening, null, a.unwrap(), {
          next,
          whenBusy,
        }),
        turns.enqueueLoopRun(second.turn, second.opening, null, b.unwrap(), {
          next,
          whenBusy,
        }),
      ]);
      expect(outcomes.sort()).toEqual(['lost', 'staged']);
      expect((await loops.findForRun(loaded.id)).unwrap()).toMatchObject({
        runs: 1,
        nextRunAt: next,
      });
      const queued: unknown[] = await dataSource.query(
        `SELECT 1 FROM bot_turn WHERE "botId" = $1 AND origin = 'loop'`,
        [bot.id],
      );
      expect(queued).toHaveLength(1);
      expect((await loopJobs()).map((job) => job.payload.run)).toContain(2);
    });

    // What breaks this: a bot busy for an hour on a 5-minute loop handed
    // twelve runs to work through when it is free.
    it('queues nothing while the last run is busy, and moves the run on', async () => {
      const bot = await create('Busy');
      const yours = sent(bot, '/loop 5m check the deploy');
      const loop = loopFor(bot, yours.turn.id);
      await turns.enqueueWithLoop(yours.turn, yours.message, loop, null);
      const loaded = (await loops.findForRun(loop.id)).unwrap();
      const whenBusy = systemClock.now().add(Duration.minutes(10)).toDate();
      const next = run(bot, loaded);
      expect(
        await turns.enqueueLoopRun(next.turn, next.opening, null, loaded, {
          next: whenBusy,
          whenBusy,
        }),
      ).toBe('busy');
      expect((await loops.findForRun(loop.id)).unwrap()).toMatchObject({
        runs: 0,
        nextRunAt: whenBusy,
      });
      const queued: unknown[] = await dataSource.query(
        `SELECT 1 FROM bot_turn WHERE "botId" = $1 AND origin = 'loop'`,
        [bot.id],
      );
      expect(queued).toEqual([]);
    });

    // What breaks this: a Stop deleting the loop while a run is being queued,
    // and the run queued after the Stop returned.
    it('queues nothing for a loop stopped before its run was claimed', async () => {
      const bot = await create('Stopped');
      const loaded = await setWithEndedFirstRun(bot);
      await loops.end(loaded, null);
      const next = run(bot, loaded);
      const at = systemClock.now().add(Duration.minutes(1)).toDate();
      expect(
        await turns.enqueueLoopRun(next.turn, next.opening, null, loaded, {
          next: at,
          whenBusy: at,
        }),
      ).toBe('lost');
    });

    it('schedules a self-paced run on the count it was loaded at, the later word winning', async () => {
      const bot = await create('Paced');
      const loaded = await setWithEndedFirstRun(bot, null);
      const soon = systemClock.now().add(Duration.minutes(1)).toDate();
      const later = systemClock.now().add(Duration.minutes(2)).toDate();
      expect(await loops.schedule(loaded, soon, null)).toBe(true);
      const again = (await loops.findForRun(loaded.id)).unwrap();
      expect(await loops.schedule(again, later, null)).toBe(true);
      expect((await loops.findForRun(loaded.id)).unwrap().nextRunAt).toEqual(later);
      // A run queued meanwhile moved the count: a word from before it is lost.
      await dataSource.query(`UPDATE bot_loop SET runs = runs + 1 WHERE id = $1`, [loaded.id]);
      expect(await loops.schedule(again, soon, null)).toBe(false);
    });

    it('ends once, with its line outside any turn, and a second end writes nothing', async () => {
      const bot = await create('Ender');
      const loaded = await setWithEndedFirstRun(bot);
      expect(await loops.end(loaded, loopEndLine(loaded, 'cleared', null))).toBe(true);
      expect(await loops.end(loaded, loopEndLine(loaded, 'cleared', null))).toBe(false);
      const lines: { turnId: string | null }[] = await dataSource.query(
        `SELECT "turnId" FROM bot_message WHERE "botId" = $1 AND event->>'kind' = 'loop'`,
        [bot.id],
      );
      expect(lines).toEqual([{ turnId: null }]);
    });

    // What breaks this: a decision read off the loop applied after a run was
    // queued or rescheduled meanwhile, ending the loop that run keeps going.
    it('ends a loop only while it is as it was read, when asked to', async () => {
      const bot = await create('Careful');
      const read = await setWithEndedFirstRun(bot, null);
      expect(
        await loops.schedule(read, systemClock.now().add(Duration.minutes(1)).toDate(), null),
      ).toBe(true);
      const stale = (await loops.findForRun(read.id)).unwrap();
      await dataSource.query(`UPDATE bot_loop SET runs = runs + 1 WHERE id = $1`, [read.id]);
      expect(await loops.end(stale, null, true)).toBe(false);
      expect((await loops.findForRun(read.id)).isSome()).toBe(true);
      expect(await loops.end(stale, null)).toBe(true);
    });

    it('stages the loop’s job when one of its runs ends, and none for any other turn', async () => {
      await dataSource.query(`DELETE FROM outbox_message`);
      const bot = await create('Finisher');
      await setWithEndedFirstRun(bot);
      const other = await runningTurn(bot);
      other.end('completed', new Date());
      await turns.finish(other, null);
      const jobs: { payload: { turnId: string } }[] = await dataSource.query(
        `SELECT payload FROM outbox_message WHERE topic = 'bot-turns' AND "eventName" = 'finish-bot-loop-run'`,
      );
      expect(jobs).toHaveLength(1);
      expect(jobs[0]?.payload.turnId).not.toBe(other.id);
    });

    it('goes with the chat: clearing the conversation deletes the loop its turn set', async () => {
      const bot = await create('Forgetful');
      const loaded = await setWithEndedFirstRun(bot);
      expect(await turns.clearConversation(bot.organizationId, bot.id)).toBe('cleared');
      expect((await loops.findForRun(loaded.id)).isNone()).toBe(true);
    });
  });
});
