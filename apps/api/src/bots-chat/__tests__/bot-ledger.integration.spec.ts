import { randomUUID } from 'node:crypto';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { botFormSpecSchema } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotMapper } from '../../bots/bot.mapper';
import { BotDocumentMapper } from '../../bots/bot-document.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentOrmEntity } from '../../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../../bots/database/bot-document-revision.orm-entity';
import { BotEntity } from '../../bots/domain/bot.entity';
import { userActor } from '../../bots/domain/bot.types';
import { BotDocumentEntity } from '../../bots/domain/bot-document.entity';
import { BotApprovalMapper } from '../bot-approval.mapper';
import { BotConversationMapper } from '../bot-conversation.mapper';
import { BotFormMapper } from '../bot-form.mapper';
import { BotGoalMapper } from '../bot-goal.mapper';
import { BotLoopMapper } from '../bot-loop.mapper';
import { BotMessageMapper } from '../bot-message.mapper';
import { BotQuestionMapper } from '../bot-question.mapper';
import { BotToolPermissionMapper } from '../bot-tool-permission.mapper';
import { BotTurnMapper } from '../bot-turn.mapper';
import { BotApprovalOrmEntity } from '../database/bot-approval.orm-entity';
import { BotApprovalRepository } from '../database/bot-approval.repository';
import { BotConversationRepository } from '../database/bot-conversation.repository';
import { BotDecisionOrmEntity } from '../database/bot-decision.orm-entity';
import { BotFormOrmEntity } from '../database/bot-form.orm-entity';
import { BotFormRepository } from '../database/bot-form.repository';
import { BotGoalOrmEntity } from '../database/bot-goal.orm-entity';
import { BotGoalRepository } from '../database/bot-goal.repository';
import { BotGoalEndOrmEntity } from '../database/bot-goal-end.orm-entity';
import { BotLedgerRepository } from '../database/bot-ledger.repository';
import { BotMessageOrmEntity } from '../database/bot-message.orm-entity';
import { BotMessageRepository } from '../database/bot-message.repository';
import { BotModelCallOrmEntity } from '../database/bot-model-call.orm-entity';
import { BotQuestionOrmEntity } from '../database/bot-question.orm-entity';
import { BotQuestionRepository } from '../database/bot-question.repository';
import { BotToolUsageOrmEntity } from '../database/bot-tool-usage.orm-entity';
import { BotTurnOrmEntity } from '../database/bot-turn.orm-entity';
import { BotTurnRepository } from '../database/bot-turn.repository';
import { BotTurnTimeOrmEntity } from '../database/bot-turn-time.orm-entity';
import { BotUsageOrmEntity } from '../database/bot-usage.orm-entity';
import { BotUsageRepository } from '../database/bot-usage.repository';
import { AddBotLedger1796627850050 } from '../database/migrations/1796627850050-AddBotLedger';
import { BotApprovalEntity } from '../domain/bot-approval.entity';
import { BotFormEntity } from '../domain/bot-form.entity';
import { BotGoalEntity } from '../domain/bot-goal.entity';
import { BotMessageEntity, type BotToolStep } from '../domain/bot-message.entity';
import { BotQuestionEntity } from '../domain/bot-question.entity';
import { takesSteer } from '../domain/bot-steer.policy';
import { BotTurnEntity } from '../domain/bot-turn.entity';

/**
 * The bots' ledger against a real Postgres, written by the paths that end
 * what it records. What breaks it: a turn counted twice or not at all, its
 * input counted with its cache, a folded steer counted as a turn, a tool
 * named with its MCP prefix, a card or goal the clear deleted leaving no
 * trace, a replaced goal or an `end_goal` with no line leaving none either,
 * two writes to one hour's bucket losing one, a ledger whose checks drift from
 * the turn's own and fail the turn's end, and a backfill that counts a steer.
 */
describe('bot ledger (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let turns: BotTurnRepository;
  let messages: BotMessageRepository;
  let approvals: BotApprovalRepository;
  let questions: BotQuestionRepository;
  let forms: BotFormRepository;
  let goals: BotGoalRepository;
  let usage: BotUsageRepository;
  let ledger: BotLedgerRepository;
  let organizationId: string;
  let userId: string;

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
        BotApprovalOrmEntity,
        BotQuestionOrmEntity,
        BotFormOrmEntity,
        BotGoalOrmEntity,
        BotModelCallOrmEntity,
        BotUsageOrmEntity,
        BotToolUsageOrmEntity,
        BotTurnTimeOrmEntity,
        BotDecisionOrmEntity,
        BotGoalEndOrmEntity,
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
      outbox,
    );
    turns = new BotTurnRepository(
      dataSource.getRepository(BotTurnOrmEntity),
      outbox,
      new BotTurnMapper(),
      new BotMessageMapper(),
      new BotConversationRepository(dataSource, new BotConversationMapper()),
      new BotGoalMapper(),
      new BotLoopMapper(),
    );
    messages = new BotMessageRepository(
      dataSource.getRepository(BotMessageOrmEntity),
      dataSource,
      new BotMessageMapper(),
    );
    approvals = new BotApprovalRepository(
      dataSource.getRepository(BotApprovalOrmEntity),
      new BotApprovalMapper(),
      outbox,
      new BotTurnMapper(),
      new BotMessageMapper(),
      new BotToolPermissionMapper(),
    );
    questions = new BotQuestionRepository(
      dataSource.getRepository(BotQuestionOrmEntity),
      new BotQuestionMapper(),
      outbox,
      new BotTurnMapper(),
      new BotMessageMapper(),
    );
    forms = new BotFormRepository(
      dataSource.getRepository(BotFormOrmEntity),
      new BotFormMapper(),
      outbox,
      new BotTurnMapper(),
      new BotMessageMapper(),
    );
    goals = new BotGoalRepository(
      dataSource.getRepository(BotGoalOrmEntity),
      dataSource,
      new BotGoalMapper(),
      new BotMessageMapper(),
    );
    usage = new BotUsageRepository(dataSource.getRepository(BotModelCallOrmEntity));
    ledger = new BotLedgerRepository(dataSource.getRepository(BotUsageOrmEntity));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = randomUUID();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    userId = randomUUID();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
  });

  async function create(name = 'Ledger'): Promise<BotEntity> {
    const bot = BotEntity.createNew({
      organizationId,
      createdByUserId: userId,
      name,
      description: '',
      avatarColor: 'mint',
      groupId: null,
      homeHostId: null,
      provider: 'anthropic',
    });
    const docs = (['soul', 'instructions'] as const).map((doc) =>
      BotDocumentEntity.initial({
        organizationId: bot.organizationId,
        botId: bot.id,
        name: doc,
        content: '',
        actor: userActor(userId),
      }),
    );
    expect(await bots.insert(bot, docs)).toBe('saved');
    return bot;
  }

  async function queued(bot: BotEntity, content: string, options: { steer?: boolean } = {}) {
    const turn = BotTurnEntity.queue({
      organizationId: bot.organizationId,
      botId: bot.id,
      requestedByUserId: userId,
      provider: 'glm',
      model: 'glm-5.3',
      effort: null,
      steer: options.steer ?? false,
    });
    const message = BotMessageEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      role: 'user',
      content,
      steps: [],
      position: 0,
    });
    await turns.enqueue(turn, message, null);
    return turn;
  }

  async function running(bot: BotEntity, content = 'Go'): Promise<BotTurnEntity> {
    const turn = (await turns.findForRun((await queued(bot, content)).id)).unwrap();
    turn.start(new Date());
    expect(await turns.claim(turn)).toBe('claimed');
    return turn;
  }

  const step = (name: string, isError = false): BotToolStep => ({
    callId: randomUUID(),
    name,
    input: {},
    output: 'done',
    isError,
    sessionId: null,
    subagents: null,
    allowedBy: null,
    mailDraft: null,
    visual: null,
    rateLimit: null,
  });

  async function said(turn: BotTurnEntity, position: number, steps: BotToolStep[] = []) {
    await messages.insert(
      BotMessageEntity.createNew({
        organizationId: turn.organizationId,
        botId: turn.botId,
        turnId: turn.id,
        role: steps.length > 0 ? 'activity' : 'assistant',
        content: steps.length > 0 ? '' : 'Done.',
        steps,
        position,
      }),
    );
  }

  const rows = (sql: string, params: unknown[]) =>
    dataSource.query(sql, params) as Promise<Record<string, unknown>[]>;

  const today = () => new Date().toISOString().slice(0, 10);
  const range = (bot?: BotEntity) => ({
    organizationId,
    from: today(),
    to: today(),
    timeZone: 'UTC',
    ...(bot ? { botId: bot.id } : {}),
  });

  it('adds two turns that end in one hour into one bucket, with fresh input, assistant messages and bare tool calls', async () => {
    const bot = await create();
    const first = await running(bot);
    await said(first, 1, [step('mcp__oppenheimer__web_search'), step('web_search', true)]);
    await said(first, 2);
    first.end('completed', new Date(), {
      inputTokens: 1_000,
      outputTokens: 40,
      cacheReadTokens: 600,
      cacheWriteTokens: 300,
    });
    // Another worker's copy, loaded while it ran, ends it too: that write loses, and counts nothing.
    const stale = BotTurnEntity.create({
      id: first.id,
      props: { ...first.getProps(), status: 'running' },
    });
    expect(await turns.finish(first, null)).toBe(true);
    stale.end('failed', new Date());
    expect(await turns.finish(stale, null)).toBe(false);

    const second = await running(bot);
    await said(second, 1, [step('remember')]);
    await said(second, 2);
    await said(second, 3);
    second.end('completed', new Date(), { inputTokens: 500, outputTokens: 10, cacheReadTokens: 0 });
    expect(await turns.finish(second, null)).toBe(true);

    const hours = await ledger.usageByHour(range(bot));
    expect(hours).toHaveLength(1);
    expect(hours[0]).toMatchObject({
      origin: 'message',
      status: 'completed',
      failure: null,
      provider: 'glm',
      model: 'glm-5.3',
      turns: 2,
      messages: 3,
      inputTokens: 100 + 500,
      outputTokens: 50,
      cacheReadTokens: 600,
      cacheWriteTokens: 300,
    });
    expect(await ledger.toolTotals(range(bot))).toEqual([
      { botId: bot.id, tool: 'remember', calls: 1, errors: 0 },
      { botId: bot.id, tool: 'web_search', calls: 2, errors: 1 },
    ]);
    // The Tools page's day by day reads the same calls as the totals.
    expect(await ledger.toolsByDay(range(bot))).toEqual([
      { day: hours[0]?.day, tool: 'remember', calls: 1, errors: 0 },
      { day: hours[0]?.day, tool: 'web_search', calls: 2, errors: 1 },
    ]);
    expect(await ledger.turnTimes(range(bot))).toMatchObject([{ botId: bot.id, turns: 2 }]);
  });

  it("keeps a failed turn's closed reason, and does not count a steer folded into the running turn", async () => {
    const bot = await create();
    const turn = await running(bot);
    const steer = await queued(bot, 'Also check staging', { steer: true });
    const taken = await turns.takeSteers(turn, (waiting) => takesSteer(turn, waiting));
    expect(taken.map((one) => one.turnId)).toEqual([steer.id]);
    turn.end('failed', new Date(), { error: 'The key was refused', failure: 'credential' });
    expect(await turns.finish(turn, null)).toBe(true);

    expect(await ledger.usageByHour(range(bot))).toMatchObject([
      { status: 'failed', failure: 'credential', turns: 1 },
    ]);
    const times = await rows(`SELECT "turnId", failure FROM bot_turn_time WHERE "botId" = $1`, [
      bot.id,
    ]);
    expect(times).toEqual([{ turnId: turn.id, failure: 'credential' }]);
  });

  it('adds concurrent model calls outside turns into one background bucket, none lost', async () => {
    const bot = await create();
    const call = {
      organizationId,
      botId: bot.id,
      purpose: 'summary' as const,
      provider: 'anthropic' as const,
      model: 'model-a',
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 30,
      cacheWriteTokens: 20,
    };
    await Promise.all(Array.from({ length: 6 }, () => usage.recordCall(call)));
    expect(await ledger.usageByHour(range(bot))).toMatchObject([
      {
        origin: 'background',
        status: 'completed',
        turns: 0,
        inputTokens: 6 * 50,
        outputTokens: 60,
        cacheReadTokens: 180,
        cacheWriteTokens: 120,
      },
    ]);
  });

  it("keeps each card's final outcome, and the clear's `cleared` for the one still waiting, past the clear", async () => {
    const bot = await create();
    // An approval, approved, whose call then failed.
    const asking = await running(bot);
    const approval = BotApprovalEntity.request({
      organizationId,
      botId: bot.id,
      turnId: asking.id,
      tool: 'start_session',
      input: {},
      summary: 'Start a session',
    });
    expect(await approvals.insertPending(approval)).toBe('inserted');
    approval.approve(userId, new Date(), null, 'once');
    expect(await approvals.saveTransition(approval)).toBe(true);
    approval.recordResult('The host is offline', true);
    expect(await approvals.saveTransition(approval)).toBe(true);
    // A card of questions, answered.
    const question = BotQuestionEntity.ask({
      organizationId,
      botId: bot.id,
      turnId: asking.id,
      questions: [
        {
          header: null,
          question: 'Which?',
          multiSelect: false,
          options: [
            { label: 'a', description: null },
            { label: 'b', description: null },
          ],
        },
      ],
      summary: 'Which?',
    });
    expect(await questions.insertPending(question)).toBe('inserted');
    question.answer(userId, new Date(), [{ picks: [0], other: null }]);
    expect(await questions.saveTransition(question)).toBe(true);
    // A form, still waiting when the chat is cleared.
    const form = BotFormEntity.ask({
      organizationId,
      botId: bot.id,
      turnId: asking.id,
      spec: botFormSpecSchema.parse({
        title: 'Release',
        fields: [{ id: 'version', kind: 'text', label: 'Version', required: true }],
      }),
    });
    expect(await forms.insertPending(form)).toBe('inserted');
    asking.end('completed', new Date());
    await turns.finish(asking, null);

    expect(await turns.clearConversation(organizationId, bot.id)).toBe('cleared');

    const decisions = await rows(
      `SELECT id, kind, tool, outcome FROM bot_decision WHERE "botId" = $1 ORDER BY kind`,
      [bot.id],
    );
    expect(decisions).toEqual([
      { id: approval.id, kind: 'approval', tool: 'start_session', outcome: 'failed' },
      { id: form.id, kind: 'form', tool: 'ask_form', outcome: 'cleared' },
      { id: question.id, kind: 'question', tool: 'ask_user', outcome: 'answered' },
    ]);
    expect(await ledger.decisions(range(bot))).toHaveLength(3);
    // The turn is gone from the chat; the ledger still counts it.
    expect(await rows(`SELECT 1 FROM bot_turn WHERE "botId" = $1`, [bot.id])).toEqual([]);
    expect(await ledger.usageByHour(range(bot))).toMatchObject([{ turns: 1 }]);
  });

  it('keeps how each goal ended: replaced, met by an end with no line, and cleared with the chat', async () => {
    const bot = await create();
    const setting = await running(bot);
    const goalFor = (objective: string) =>
      BotGoalEntity.set({
        organizationId,
        botId: bot.id,
        originTurnId: setting.id,
        objective,
        tokenBudget: null,
        credentialScopes: null,
        timeZone: null,
      });
    const replaced = goalFor('Triage the bugs');
    await goals.set(replaced);
    const met = goalFor('Ship it');
    await goals.set(met);
    // Spend added in place, as a goal's turn's end adds it.
    await dataSource.query(
      `UPDATE bot_goal SET "tokensUsed" = 4200, continuations = 2 WHERE id = $1`,
      [met.id],
    );
    expect(await goals.end(met, 'met', null)).toBe(true);
    expect(await goals.end(met, 'met', null)).toBe(false);
    const cleared = goalFor('Watch the deploy');
    await goals.set(cleared);
    setting.end('completed', new Date());
    await turns.finish(setting, null);
    expect(await turns.clearConversation(organizationId, bot.id)).toBe('cleared');

    const ends = await rows(
      `SELECT "goalId", ending, continuations, "tokensUsed" FROM bot_goal_end WHERE "botId" = $1 ORDER BY "endedAt", ending`,
      [bot.id],
    );
    expect(ends).toEqual([
      { goalId: replaced.id, ending: 'replaced', continuations: 0, tokensUsed: '0' },
      { goalId: met.id, ending: 'met', continuations: 2, tokensUsed: '4200' },
      { goalId: cleared.id, ending: 'cleared', continuations: 0, tokensUsed: '0' },
    ]);
    expect(await ledger.goalEnds(range(bot))).toEqual(
      expect.arrayContaining([
        { botId: bot.id, ending: 'met', goals: 1, continuations: 2, tokensUsed: 4200 },
      ]),
    );
  });

  // Analytics' Bots tab reads the time to decide as the range's own median and
  // p75. What breaks it: an expired or cleared card counted as decided in no
  // time, a median taken of the tools' medians, or the range cut at UTC
  // midnight rather than the reader's.
  it('reads the time to decide over the decided cards alone, per tool and over the range', async () => {
    const bot = await create();
    const asked = Date.parse('2026-11-30T10:00:00Z');
    const card = (tool: string, outcome: string, seconds: number) =>
      dataSource.query(
        `INSERT INTO bot_decision ("id", "organizationId", "botId", "kind", "tool", "outcome", "askedAt", "decidedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          randomUUID(),
          organizationId,
          bot.id,
          tool === 'ask_user' ? 'question' : 'approval',
          tool,
          outcome,
          new Date(asked),
          new Date(asked + seconds * 1000),
        ],
      );
    await card('run_command', 'approved', 10);
    await card('run_command', 'approved', 20);
    await card('run_command', 'failed', 30);
    await card('run_command', 'expired', 3600);
    await card('ask_user', 'answered', 100);
    await card('ask_user', 'cleared', 0);
    const span = { organizationId, from: '2026-11-30', to: '2026-11-30', timeZone: 'UTC' };

    expect(await ledger.decisionTimes(span)).toEqual([
      {
        botId: null,
        kind: null,
        tool: null,
        asked: 6,
        approved: 3,
        decided: 4,
        medianDecideMs: 25_000,
        p75DecideMs: 47_500,
      },
      {
        botId: bot.id,
        kind: 'approval',
        tool: 'run_command',
        asked: 4,
        approved: 3,
        decided: 3,
        medianDecideMs: 20_000,
        p75DecideMs: 25_000,
      },
      {
        botId: bot.id,
        kind: 'question',
        tool: 'ask_user',
        asked: 2,
        approved: 0,
        decided: 1,
        medianDecideMs: 100_000,
        p75DecideMs: 100_000,
      },
    ]);
    // Decided at 10:00 UTC: the next day already in Kiritimati, UTC+14.
    expect(await ledger.decisionTimes({ ...span, timeZone: 'Pacific/Kiritimati' })).toMatchObject([
      { botId: null, asked: 0, medianDecideMs: null },
    ]);
    expect(
      await ledger.decisionTimes({
        ...span,
        from: '2026-12-01',
        to: '2026-12-01',
        timeZone: 'Pacific/Kiritimati',
      }),
    ).toMatchObject([{ botId: null, asked: 6 }, {}, {}]);
  });

  it("puts a turn's hour on the reader's calendar day, not UTC's", async () => {
    const bot = await create();
    await dataSource.query(
      `INSERT INTO bot_usage ("organizationId", "botId", "hourStart", "origin", "status", "failure",
                              "provider", "model", "turns")
       VALUES ($1, $2, '2026-11-30T23:00:00Z', 'routine', 'completed', '', 'anthropic', 'claude-sonnet-4', 1)`,
      [organizationId, bot.id],
    );
    const madrid = { organizationId, timeZone: 'Europe/Madrid' };
    expect(await ledger.usageByHour({ ...madrid, from: '2026-11-30', to: '2026-11-30' })).toEqual(
      [],
    );
    expect(
      await ledger.usageByHour({ ...madrid, from: '2026-12-01', to: '2026-12-01' }),
    ).toMatchObject([{ day: '2026-12-01', origin: 'routine', turns: 1 }]);
  });

  it('goes with the bot, and with nothing else', async () => {
    const bot = await create();
    const turn = await running(bot);
    turn.end('completed', new Date());
    await turns.finish(turn, null);
    await dataSource.query(`DELETE FROM bot WHERE id = $1`, [bot.id]);
    for (const table of [
      'bot_usage',
      'bot_tool_usage',
      'bot_turn_time',
      'bot_decision',
      'bot_goal_end',
    ]) {
      expect(await rows(`SELECT 1 FROM ${table} WHERE "botId" = $1`, [bot.id])).toEqual([]);
    }
  });

  // The ledger's write rides in the turn's end: a value the turn may hold
  // that the ledger refuses would fail the end itself.
  it("allows every origin, failure and provider the turn's own checks allow", async () => {
    const listOf = async (table: string, constraint: string) => {
      const [{ definition }] = await rows(
        `SELECT pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
          WHERE c.conrelid = $1::regclass AND c.conname = $2`,
        [table, constraint],
      );
      return [...String(definition).matchAll(/'([a-z_]+)'::/g)].map((match) => match[1]);
    };
    const turnOrigins = await listOf('bot_turn', 'CHK_bot_turn_origin');
    expect(await listOf('bot_usage', 'CHK_bot_usage_origin')).toEqual([
      ...turnOrigins,
      'background',
    ]);
    expect(await listOf('bot_turn_time', 'CHK_bot_turn_time_origin')).toEqual(turnOrigins);
    const failures = await listOf('bot_turn', 'CHK_bot_turn_failure');
    expect(await listOf('bot_usage', 'CHK_bot_usage_failure')).toEqual(
      expect.arrayContaining(failures),
    );
    expect(await listOf('bot_turn_time', 'CHK_bot_turn_time_failure')).toEqual(
      expect.arrayContaining(failures),
    );
    expect(await listOf('bot_usage', 'CHK_bot_usage_provider')).toEqual(
      await listOf('bot_turn', 'CHK_bot_turn_provider'),
    );
  });

  // Last: it drops and rebuilds the ledger from the rows still held.
  it('backfills from the rows still held, skipping a steer folded into another turn', async () => {
    const bot = await create();
    const turn = await running(bot);
    const steer = await queued(bot, 'And this', { steer: true });
    // A steer with a source key is ended empty rather than deleted: the kind the backfill must skip.
    await dataSource.query(`UPDATE bot_turn SET "sourceKey" = 'telegram:1:2' WHERE id = $1`, [
      steer.id,
    ]);
    await turns.takeSteers(turn, () => true);
    await said(turn, 1, [step('mcp__oppenheimer__notify')]);
    await said(turn, 2);
    turn.end('completed', new Date(), { inputTokens: 900, outputTokens: 9, cacheReadTokens: 800 });
    await turns.finish(turn, null);
    const question = BotQuestionEntity.ask({
      organizationId,
      botId: bot.id,
      turnId: turn.id,
      questions: [
        {
          header: null,
          question: 'Which?',
          multiSelect: false,
          options: [
            { label: 'a', description: null },
            { label: 'b', description: null },
          ],
        },
      ],
      summary: 'Which?',
    });
    await questions.insertPending(question);
    question.dismiss(userId, new Date(), null);
    await questions.saveTransition(question);
    const [kept] = await rows(`SELECT status, "startedAt" FROM bot_turn WHERE id = $1`, [steer.id]);
    expect(kept).toEqual({ status: 'completed', startedAt: null });
    const live = {
      usage: await ledger.usageByHour(range(bot)),
      tools: await ledger.toolTotals(range(bot)),
      decisions: await ledger.decisions(range(bot)),
    };

    const migration = new AddBotLedger1796627850050();
    const runner = dataSource.createQueryRunner();
    try {
      await runner.startTransaction();
      await migration.down(runner);
      await migration.up(runner);
      await runner.commitTransaction();
    } finally {
      await runner.release();
    }

    expect(await ledger.usageByHour(range(bot))).toEqual(live.usage);
    expect(await ledger.toolTotals(range(bot))).toEqual(live.tools);
    expect(await ledger.decisions(range(bot))).toEqual(
      live.decisions.map((decision) => ({ ...decision, medianDecideMs: expect.any(Number) })),
    );
    expect(await rows(`SELECT "turnId" FROM bot_turn_time WHERE "botId" = $1`, [bot.id])).toEqual([
      { turnId: turn.id },
    ]);
  });
});
