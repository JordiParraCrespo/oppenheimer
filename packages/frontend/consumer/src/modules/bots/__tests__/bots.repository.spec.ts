import { AppError } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BotsErrors } from '../bots.errors';

/**
 * The bots repository maps the API's rows into entities and hands a
 * refusal over with the server's code, which is what the instructions editor
 * branches on when a save lands over a newer revision.
 */

const sdk = vi.hoisted(() => ({
  findBots: vi.fn(),
  createBot: vi.fn(),
  updateBotDocument: vi.fn(),
  saveBotMemory: vi.fn(),
  findBotDocumentRevisions: vi.fn(),
  findBotFollowUps: vi.fn(),
  findBotApprovals: vi.fn(),
  findPersonAbout: vi.fn(),
  findPersonFacts: vi.fn(),
  findBotConversation: vi.fn(),
  exportBotConversation: vi.fn(),
  findPendingBotQuestion: vi.fn(),
  answerBotQuestion: vi.fn(),
}));

vi.mock('@oppenheimer/api-client', () => ({ heyApiSdk: sdk }));

function ok(data: unknown) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

function refused(status: number, body: unknown) {
  return { data: undefined, error: body, response: new Response(null, { status }) };
}

const { BotsRepository } = await import('../bots.repository');
const { documentConflictRevision, isMemoryConflict } = await import('../bot.entity');

function botDto(overrides: Record<string, unknown> = {}) {
  return {
    id: 'bot-1',
    name: 'New Bot',
    description: '',
    avatarColor: 'tangerine',
    groupId: null,
    position: 0,
    homeHostId: null,
    model: null,
    effort: 'medium',
    permission: 'auto',
    learnAutomatically: false,
    createdAt: '2026-10-14T09:00:00.000Z',
    updatedAt: '2026-10-14T09:00:00.000Z',
    lastActivityAt: '2026-10-14T09:30:00.000Z',
    lastMessagePreview: 'Shipped the release notes.',
    ...overrides,
  };
}

/** One page of `GET /bots` (or `GET /bot-groups`), `page` of `totalPages`. */
function pageOf(data: unknown[], page = 1, totalPages = 1, total = data.length) {
  return { data, meta: { total, page, limit: 100, totalPages } };
}

describe('BotsRepository', () => {
  let repository: InstanceType<typeof BotsRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new BotsRepository();
  });

  it('maps a bot, parsing its dates and keeping an unchosen host as null', async () => {
    sdk.findBots.mockResolvedValue(ok(pageOf([botDto()])));

    const {
      items: [bot],
    } = await repository.findEvery();

    expect(bot?.name).toBe('New Bot');
    expect(bot?.avatarColor).toBe('tangerine');
    expect(bot?.homeHostId).toBeNull();
    expect(bot?.lastActivityAt).toEqual(new Date('2026-10-14T09:30:00.000Z'));
    expect(bot?.lastMessagePreview).toBe('Shipped the release notes.');
  });

  it('treats an absent body as a failed read, not an empty sidebar', async () => {
    sdk.findBots.mockResolvedValue(ok(undefined));

    const error = await repository.findEvery().catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(BotsErrors.FETCH_LIST_FAILED.code);
  });

  it('walks the bots page after page, each once, and sends a search as typed, wildcards and all', async () => {
    sdk.findBots
      .mockResolvedValueOnce(ok(pageOf([botDto({ id: 'b-1' }), botDto({ id: 'b-2' })], 1, 2, 3)))
      // A reorder between the reads pushed b-2 onto the next page: it is listed once.
      .mockResolvedValueOnce(ok(pageOf([botDto({ id: 'b-2' }), botDto({ id: 'b-3' })], 2, 2, 3)));

    const walk = await repository.findEvery();

    expect(walk.items.map((bot) => bot.id)).toEqual(['b-1', 'b-2', 'b-3']);
    expect(walk.stoppedShort).toBeNull();
    expect(sdk.findBots.mock.calls.map(([options]) => options.query)).toEqual([
      { limit: 100 },
      { page: 2, limit: 100 },
    ]);

    sdk.findBots.mockResolvedValueOnce(ok(pageOf([])));
    await repository.findPage({ q: '  50%_😀 ', limit: 20 });
    expect(sdk.findBots.mock.calls.at(-1)?.[0].query).toEqual({ q: '50%_😀', limit: 20 });
  });

  it('keeps the bots read when a later page fails, and says it stopped short', async () => {
    sdk.findBots
      .mockResolvedValueOnce(ok(pageOf([botDto({ id: 'b-1' })], 1, 3, 250)))
      .mockResolvedValueOnce(refused(503, { title: 'down' }));

    const walk = await repository.findEvery();

    expect(walk.items.map((bot) => bot.id)).toEqual(['b-1']);
    expect((walk.stoppedShort as AppError).code).toBe(BotsErrors.LIST_STOPPED_SHORT.code);
  });

  it('creates a blank bot by sending no fields, so the API names and colours it', async () => {
    sdk.createBot.mockResolvedValue(ok(botDto()));

    await repository.create();

    expect(sdk.createBot).toHaveBeenCalledWith({ body: {} });
  });

  it('sends the revision the editor loaded with a save', async () => {
    sdk.updateBotDocument.mockResolvedValue(
      ok({
        name: 'instructions',
        content: '# Job',
        revision: 3,
        updatedBy: 'user',
        updatedByUserId: 'u',
        updatedAt: '2026-10-14T10:00:00.000Z',
      }),
    );

    const saved = await repository.saveDocument('bot-1', 'instructions', {
      content: '# Job',
      baseRevision: 2,
    });

    expect(sdk.updateBotDocument).toHaveBeenCalledWith({
      path: { id: 'bot-1', name: 'instructions' },
      body: { content: '# Job', baseRevision: 2 },
    });
    expect(saved.revision).toBe(3);
  });

  it('tells a memory save refused for changed facts from any other failure', async () => {
    const save = {
      changed: [],
      added: [],
      removed: [{ id: 'f-1', seenAt: '2026-10-14T10:00:00Z' }],
    };
    const failing = async (status: number, code: string) => {
      sdk.saveBotMemory.mockResolvedValue(refused(status, { type: 'x', title: 'x', status, code }));
      return repository.saveMemory('bot-1', save).catch((thrown: unknown) => thrown);
    };
    expect(isMemoryConflict(await failing(409, 'BOTS_057'))).toBe(true);
    expect(isMemoryConflict(await failing(409, 'BOTS_006'))).toBe(false);
    expect(sdk.saveBotMemory).toHaveBeenCalledWith({ path: { id: 'bot-1' }, body: save });
  });

  it('hands a save over a newer revision back with the server’s code and revision', async () => {
    sdk.updateBotDocument.mockResolvedValue(
      refused(409, {
        type: 'https://oppenheimer.dev/errors#bots_006',
        title: 'The document was changed since it was loaded',
        status: 409,
        code: 'BOTS_006',
        detail: 'instructions is at revision 4, not 2',
        revision: 4,
      }),
    );

    const error = await repository
      .saveDocument('bot-1', 'instructions', { content: 'x', baseRevision: 2 })
      .catch((thrown: unknown) => thrown);

    expect((error as AppError).code).toBe('BOTS_006');
    expect(documentConflictRevision(error)).toBe(4);
  });

  // What breaks this: the page's cursor dropped, so the history ends at its
  // first page, or the next page asked for without the cursor it was handed.
  it('maps a page of revisions newest first, keeping a revert’s source and the next page’s cursor', async () => {
    sdk.findBotDocumentRevisions.mockResolvedValue(
      ok({
        meta: { limit: 50, nextCursor: 'older' },
        data: [
          {
            id: 'r3',
            name: 'instructions',
            revision: 3,
            content: '',
            author: 'user',
            authorUserId: 'u',
            note: '',
            revertedFrom: 1,
            createdAt: '2026-10-14T11:00:00.000Z',
          },
        ],
      }),
    );

    const page = await repository.findRevisions('bot-1', 'instructions');
    const [revision] = page.revisions;

    expect(revision?.revertedFrom).toBe(1);
    expect(revision?.createdAt).toEqual(new Date('2026-10-14T11:00:00.000Z'));
    expect(page.nextCursor).toBe('older');
    expect(sdk.findBotDocumentRevisions).toHaveBeenLastCalledWith({
      path: { id: 'bot-1', name: 'instructions' },
      query: {},
    });

    await repository.findRevisions('bot-1', 'instructions', 'older');
    expect(sdk.findBotDocumentRevisions).toHaveBeenLastCalledWith({
      path: { id: 'bot-1', name: 'instructions' },
      query: { cursor: 'older' },
    });
  });

  // What breaks this: the panel's follow-ups read as every status and
  // filtered in the browser, so an active one past the first page is lost and
  // the count of what the bot watches is the page's, not the API's.
  it('asks for follow-ups in one status and keeps the count the API gives for it', async () => {
    sdk.findBotFollowUps.mockResolvedValue(
      ok({
        meta: { limit: 3, nextCursor: 'next', total: 5 },
        data: [
          {
            id: 'f1',
            target: 'staging.example.com/health',
            status: 'active',
            nextCheckAt: '2026-10-14T12:00:00.000Z',
          },
        ],
      }),
    );

    const page = await repository.findFollowUps('bot-1', { status: 'active', limit: 3 });

    expect(sdk.findBotFollowUps).toHaveBeenCalledWith({
      path: { id: 'bot-1' },
      query: { status: 'active', limit: 3 },
    });
    expect(page.total).toBe(5);
    expect(page.followUps).toEqual([
      {
        id: 'f1',
        target: 'staging.example.com/health',
        status: 'active',
        nextCheckAt: new Date('2026-10-14T12:00:00.000Z'),
      },
    ]);
  });

  it('reads the waiting card off the page of pending approvals, and none from an empty one', async () => {
    sdk.findBotApprovals.mockResolvedValue(ok({ meta: { limit: 1, nextCursor: null }, data: [] }));

    expect(await repository.findPendingApproval('bot-1')).toBeNull();
    expect(sdk.findBotApprovals).toHaveBeenCalledWith({
      path: { id: 'bot-1' },
      query: { status: 'pending', limit: 1 },
    });
  });

  // What breaks this: Settings → Memory read as one unbounded list, the
  // page's cursor or total dropped (the heading counts one page, the rest
  // unreachable), or the next page asked for without its cursor.
  it('maps a page of the facts about the person with its cursor and total, and asks after a cursor', async () => {
    sdk.findPersonFacts.mockResolvedValue(
      ok({
        meta: { limit: 50, nextCursor: 'older', total: 51 },
        data: [
          {
            id: 'f1',
            content: 'Prefers squash merges.',
            source: 'bot',
            tier: 'profile',
            scope: 'person',
            botId: 'bot-2',
            createdAt: '2026-10-14T11:00:00.000Z',
            updatedAt: '2026-10-14T11:00:00.000Z',
          },
        ],
      }),
    );

    const page = await repository.findPersonFacts();

    expect(page.total).toBe(51);
    expect(page.nextCursor).toBe('older');
    expect(page.facts.map((fact) => [fact.id, fact.botId, fact.createdAt])).toEqual([
      ['f1', 'bot-2', new Date('2026-10-14T11:00:00.000Z')],
    ]);
    expect(sdk.findPersonFacts).toHaveBeenLastCalledWith({ query: {} });

    await repository.findPersonFacts('older');
    expect(sdk.findPersonFacts).toHaveBeenLastCalledWith({ query: { cursor: 'older' } });
  });

  it('reads what the person wrote about themselves, never saved as a null time', async () => {
    sdk.findPersonAbout.mockResolvedValue(ok({ about: '', updatedAt: null }));

    expect(await repository.findPersonAbout()).toEqual({ about: '', updatedAt: null });
  });

  it('maps a conversation, and finds the turn Stop applies to', async () => {
    const turn = (id: string, status: string, startedAt: string | null) => ({
      id,
      status,
      provider: 'glm',
      model: 'glm-5.3',
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      contextTokens: null,
      contextWindow: null,
      planLimits: null,
      cancelRequested: false,
      createdAt: '2026-10-15T09:00:00.000Z',
      startedAt,
      endedAt: null,
    });
    sdk.findBotConversation.mockResolvedValue(
      ok({
        messages: [
          {
            id: 'm1',
            turnId: 't1',
            role: 'activity',
            content: '',
            steps: [
              {
                callId: 'c1',
                name: 'read',
                input: {},
                output: null,
                isError: false,
                sessionId: null,
                subagents: null,
                mailDraft: null,
                visual: null,
                rateLimit: null,
                outcome: null,
              },
            ],
            createdAt: '2026-10-15T09:00:01.000Z',
          },
        ],
        turns: [turn('t1', 'queued', null), turn('t2', 'running', '2026-10-15T09:00:02.000Z')],
      }),
    );
    const conversation = await repository.findConversation('bot-1');
    expect(conversation.messages[0]?.steps[0]?.output).toBeNull();
    expect(conversation.messages[0]?.createdAt).toEqual(new Date('2026-10-15T09:00:01.000Z'));
    expect(conversation.turns[0]?.startedAt).toBeNull();
    expect(conversation.activeTurn?.id).toBe('t2');
  });

  it('reads the room left off the newest turns that said, and your messages waiting behind the running turn, steers marked', async () => {
    const turn = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
      id,
      status,
      provider: 'chatgpt',
      model: 'model-placeholder',
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      contextTokens: null,
      contextWindow: null,
      planLimits: null,
      cancelRequested: false,
      steer: false,
      createdAt: '2026-10-15T09:00:00.000Z',
      startedAt: null,
      endedAt: null,
      ...extra,
    });
    const asked = (id: string, turnId: string, content: string) => ({
      id,
      turnId,
      role: 'user',
      content,
      steps: [],
      createdAt: '2026-10-15T09:00:00.000Z',
    });
    sdk.findBotConversation.mockResolvedValue(
      ok({
        messages: [
          asked('m3', 't3', 'Look first'),
          asked('m4', 't4', 'Then ship it'),
          asked('m6', 't6', 'Skip the tests'),
        ],
        turns: [
          turn('t1', 'completed', {
            contextTokens: 9_000,
            planLimits: {
              fiveHour: { usedPercent: 12, resetsAt: '2026-10-15T12:00:00.000Z' },
              sevenDay: null,
            },
          }),
          // A newer turn on a key: its context is the latest, the plan stays t1's.
          turn('t2', 'completed', { contextTokens: 41_000, contextWindow: 200_000 }),
          turn('t3', 'running'),
          turn('t4', 'queued'),
          turn('t5', 'queued'),
          turn('t6', 'queued', { steer: true }),
        ],
      }),
    );
    const conversation = await repository.findConversation('bot-1');
    expect(conversation.roomLeft).toEqual({
      context: { tokens: 41_000, window: 200_000 },
      planLimits: {
        fiveHour: { usedPercent: 12, resetsAt: new Date('2026-10-15T12:00:00.000Z') },
        sevenDay: null,
      },
    });
    // t5 was opened by no message of yours (a routine): it stays in the transcript.
    expect(conversation.waitingMessages).toEqual([
      { turnId: 't4', text: 'Then ship it', images: 0, steer: false },
      { turnId: 't6', text: 'Skip the tests', images: 0, steer: true },
    ]);
  });

  it('hands the composer what you wrote, newest first, a message sent twice in a row once', async () => {
    const said = (id: string, role: string, content: string) => ({
      id,
      turnId: null,
      role,
      content,
      steps: [],
      createdAt: '2026-10-15T09:00:00.000Z',
    });
    sdk.findBotConversation.mockResolvedValue(
      ok({
        messages: [
          said('m1', 'user', 'Run the tests'),
          said('m2', 'assistant', 'Done.'),
          said('m3', 'user', 'Ship it'),
          said('m4', 'user', 'Ship it'),
          said('m5', 'user', '  '),
          said('m6', 'event', 'A routine ran'),
        ],
        turns: [],
      }),
    );
    const conversation = await repository.findConversation('bot-1');
    expect(conversation.sentTexts).toEqual(['Ship it', 'Run the tests']);
  });

  it('keeps the session an approved call started, which of its lines it is and why it failed, for the chat to draw', async () => {
    sdk.findBotConversation.mockResolvedValue(
      ok({
        messages: [
          {
            id: 'm1',
            turnId: 't1',
            role: 'event',
            content: 'Ana approved: Start it',
            steps: [],
            event: {
              kind: 'approval',
              outcome: 'approved',
              tool: 'sessions_start',
              summary: 'Start it',
              fromBotId: null,
              fromBotName: null,
              expectsReply: null,
              sessionId: 's-1',
              approvalId: 'a-1',
              stage: 'finished',
              reason: 'Exit code 1',
            },
            createdAt: '2026-10-15T09:00:01.000Z',
          },
        ],
        turns: [],
      }),
    );
    const conversation = await repository.findConversation('bot-1');
    // Without its stage, the line over the report reads "You approved" a second time.
    expect(conversation.messages[0]?.event).toMatchObject({
      kind: 'approval',
      sessionId: 's-1',
      approvalId: 'a-1',
      stage: 'finished',
      reason: 'Exit code 1',
    });
  });

  it('reads a card of questions as its own card, and sends one answer per question', async () => {
    const card = {
      id: 'q-1',
      turnId: 't1',
      questions: [
        {
          header: 'Repo',
          question: 'Which repository?',
          multiSelect: false,
          options: [
            { label: 'acme/web', description: null },
            { label: 'acme/api', description: 'The API' },
          ],
        },
      ],
      summary: 'Which repository?',
      status: 'pending',
      answers: null,
      note: null,
      decidedAt: null,
      createdAt: '2026-10-15T09:00:00.000Z',
    };
    sdk.findPendingBotQuestion.mockResolvedValue(ok({ question: card }));
    const pending = await repository.findPendingQuestion('bot-1');
    expect(pending).toMatchObject({ id: 'q-1', summary: 'Which repository?', status: 'pending' });
    expect(pending?.questions[0]?.options[1]).toEqual({
      label: 'acme/api',
      description: 'The API',
    });

    sdk.findPendingBotQuestion.mockResolvedValue(ok({ question: null }));
    expect(await repository.findPendingQuestion('bot-1')).toBeNull();

    sdk.answerBotQuestion.mockResolvedValue(ok({ ...card, status: 'answered' }));
    await repository.answerQuestion('bot-1', 'q-1', [{ picks: [1], other: null }]);
    expect(sdk.answerBotQuestion).toHaveBeenCalledWith({
      path: { id: 'bot-1', questionId: 'q-1' },
      body: { answers: [{ picks: [1], other: null }] },
    });
  });

  it('reads a decided card of questions on its event, with each answer', async () => {
    sdk.findBotConversation.mockResolvedValue(
      ok({
        messages: [
          {
            id: 'm1',
            turnId: 't1',
            role: 'event',
            content: 'Ana answered your questions.',
            steps: [],
            event: {
              kind: 'question',
              outcome: 'answered',
              summary: 'Which repository?',
              answers: [{ question: 'Which repository?', answer: 'acme/api' }],
            },
            createdAt: '2026-10-15T09:00:01.000Z',
          },
        ],
        turns: [],
      }),
    );
    const conversation = await repository.findConversation('bot-1');
    expect(conversation.messages[0]?.event).toEqual({
      kind: 'question',
      outcome: 'answered',
      summary: 'Which repository?',
      answers: [{ question: 'Which repository?', answer: 'acme/api' }],
    });
  });

  describe('exportConversation', () => {
    function lines(...messages: Record<string, unknown>[]) {
      const text = messages.map((message) => `${JSON.stringify(message)}\n`).join('');
      return new Response(text).body as ReadableStream<Uint8Array>;
    }
    const said = (id: string, content: string) => ({
      id,
      turnId: 't1',
      role: 'user',
      content,
      steps: [],
      event: null,
      createdAt: '2026-10-15T10:00:00.000Z',
    });

    it('asks for the body as a stream and hands each line on as a message', async () => {
      sdk.exportBotConversation.mockResolvedValue(ok(lines(said('m1', 'One'), said('m2', 'Two'))));
      const read: string[] = [];
      for await (const message of await repository.exportConversation('bot-1')) {
        read.push(message.content);
        expect(message.createdAt).toBeInstanceOf(Date);
      }
      expect(read).toEqual(['One', 'Two']);
      expect(sdk.exportBotConversation).toHaveBeenCalledWith({
        path: { id: 'bot-1' },
        parseAs: 'stream',
      });
    });

    it('fails the export with its own code when a line cannot be read', async () => {
      sdk.exportBotConversation.mockResolvedValue(
        ok(new Response('{"id":"m1"\nnot json\n').body as ReadableStream<Uint8Array>),
      );
      const reading = (async () => {
        for await (const _ of await repository.exportConversation('bot-1')) {
          // drained
        }
      })();
      await expect(reading).rejects.toMatchObject({
        code: BotsErrors.EXPORT_CONVERSATION_FAILED.code,
      });
    });
  });
});
