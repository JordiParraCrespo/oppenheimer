import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration } from '@oppenheimer/backend-core';
import { botDefaultModel, botFormSpecSchema, type Scope } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { botLookupResolverFake } from '../../../../bots/__tests__/bots-collaborators.spec-support';
import {
  modelProviderCredentialRepositoryFake,
  providerKeySealerFake,
} from '../../../../bots/__tests__/bots-ports.spec-support';
import { BotEntity } from '../../../../bots/domain/bot.entity';
import { ModelProviderCredentialEntity } from '../../../../bots/domain/model-access/model-provider-credential.entity';
import {
  botApprovalRepositoryFake,
  botAttachmentRepositoryFake,
  botFormRepositoryFake,
  botQuestionRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import {
  botGoalResolverFake,
  botLoopResolverFake,
} from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import { BotWaitingCardResolver } from '../../../application/approvals/bot-waiting-card.resolver';
import type { BotGoalResolver } from '../../../application/follow-ups/bot-goal.resolver';
import type { BotLoopResolver } from '../../../application/follow-ups/bot-loop.resolver';
import { BotMessageAttachmentsResolver } from '../../../application/messages/bot-message-attachments.resolver';
import { BotSentTurnResolver } from '../../../application/turns/bot-sent-turn.resolver';
import type { BotApprovalRepositoryPort } from '../../../database/bot-approval.repository.port';
import type { BotAttachmentRepositoryPort } from '../../../database/bot-attachment.repository.port';
import type { BotFormRepositoryPort } from '../../../database/bot-form.repository.port';
import type { BotQuestionRepositoryPort } from '../../../database/bot-question.repository.port';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { BotApprovalEntity } from '../../../domain/approvals/bot-approval.entity';
import { BotGoalEntity } from '../../../domain/follow-ups/bot-goal.entity';
import { BotLoopEntity } from '../../../domain/follow-ups/bot-loop.entity';
import { BotAttachmentEntity } from '../../../domain/messages/bot-attachment.entity';
import { BotFormEntity } from '../../../domain/questions/bot-form.entity';
import { BotQuestionEntity } from '../../../domain/questions/bot-question.entity';
import { SendBotMessageCommand } from '../send-bot-message.command';
import { SendBotMessageCommandHandler } from '../send-bot-message.command-handler';

/**
 * Sending a bot a message: a queued turn on the bot's provider and model as
 * they are now, with your message first, or a refusal where the person can
 * fix it — no key for the provider, no sealing key on the server — with
 * nothing queued. A card the bot is waiting on expires with the message.
 * `/goal <condition>` sets the bot's goal on the turn it queues, and
 * `/loop …` its loop; `/goal` alone, `/goal clear` and `/loop stop` are
 * refused before anything is written.
 */
const scope: AccessScope = {
  userId: randomUUID(),
  organizationId: randomUUID(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function setup(
  options: {
    key?: boolean;
    sealer?: boolean;
    pending?: boolean;
    question?: boolean;
    form?: boolean;
    lost?: boolean;
    provider?: BotEntity['provider'];
    replaced?: BotGoalEntity;
    replacedLoop?: BotLoopEntity;
  } = {},
) {
  const bot = BotEntity.createNew({
    organizationId: scope.organizationId as string,
    createdByUserId: scope.userId,
    name: 'Glm Bot',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: options.provider ?? 'glm',
  });
  const turns = {
    enqueue: vi.fn<BotTurnRepositoryPort['enqueue']>(async () => 'staged'),
    enqueueWithGoal: vi.fn<BotTurnRepositoryPort['enqueueWithGoal']>(async () => ({
      outcome: 'staged',
      replaced: options.replaced ?? null,
    })),
    enqueueWithLoop: vi.fn<BotTurnRepositoryPort['enqueueWithLoop']>(async () => ({
      outcome: 'staged',
      replaced: options.replacedLoop ?? null,
    })),
  };
  const goals = {
    cancelWaiting: vi.fn<BotGoalResolver['cancelWaiting']>(async () => undefined),
  };
  const loops = {
    cancelWaiting: vi.fn<BotLoopResolver['cancelWaiting']>(async () => undefined),
  };
  const uploads: BotAttachmentEntity[] = [];
  const attachments = {
    findManyForBot: vi.fn(async (_org: string, _bot: string, ids: readonly string[]) =>
      uploads.filter((upload) => ids.includes(upload.id)),
    ),
  } satisfies Partial<BotAttachmentRepositoryPort>;
  const stored = ModelProviderCredentialEntity.createNew({
    organizationId: bot.organizationId,
    provider: bot.provider,
    sealedKey: Buffer.from('sealed'),
    keyHint: 'k3y4',
    updatedByUserId: scope.userId,
  });
  const credentials = {
    findOne: vi.fn(async () => ((options.key ?? true) ? Some(stored) : None)),
  };
  const sealer = providerKeySealerFake({ isConfigured: () => options.sealer ?? true });
  const stream = botStreamFake({ publish: async () => undefined });
  const card = BotApprovalEntity.request({
    organizationId: bot.organizationId,
    botId: bot.id,
    turnId: randomUUID(),
    tool: 'sessions_start',
    input: { task: 'x' },
    summary: 'Start Claude Code on build-02',
  });
  const approvals = {
    findPending: vi.fn(async () => (options.pending ? Some(card) : None)),
    saveTransition: vi.fn(async () => !options.lost),
  } satisfies Partial<BotApprovalRepositoryPort>;
  const asked = BotQuestionEntity.ask({
    organizationId: bot.organizationId,
    botId: bot.id,
    turnId: randomUUID(),
    questions: [
      {
        header: null,
        question: 'Which repository?',
        multiSelect: false,
        options: [
          { label: 'acme/api', description: null },
          { label: 'acme/web', description: null },
        ],
      },
    ],
    summary: 'Which repository?',
  });
  const questions = {
    findPending: vi.fn(async () => (options.question ? Some(asked) : None)),
    saveTransition: vi.fn(async () => !options.lost),
  } satisfies Partial<BotQuestionRepositoryPort>;
  const filling = BotFormEntity.ask({
    organizationId: bot.organizationId,
    botId: bot.id,
    turnId: randomUUID(),
    spec: botFormSpecSchema.parse({
      title: 'Release details',
      fields: [{ id: 'version', kind: 'text', label: 'Version' }],
    }),
  });
  const forms = {
    findPending: vi.fn(async () => (options.form ? Some(filling) : None)),
    saveTransition: vi.fn(async () => !options.lost),
  } satisfies Partial<BotFormRepositoryPort>;
  const handler = new SendBotMessageCommandHandler(
    botLookupResolverFake({ bot: async () => bot }),
    modelProviderCredentialRepositoryFake(credentials),
    sealer,
    stream,
    new BotWaitingCardResolver(
      botApprovalRepositoryFake(approvals),
      botQuestionRepositoryFake(questions),
      botFormRepositoryFake(forms),
      stream,
      CALL_CLOCK,
    ),
    new BotMessageAttachmentsResolver(botAttachmentRepositoryFake(attachments)),
    new BotSentTurnResolver(
      botTurnRepositoryFake(turns),
      botGoalResolverFake(goals),
      botLoopResolverFake(loops),
      CALL_CLOCK,
    ),
  );
  const upload = () => {
    const created = BotAttachmentEntity.upload(
      {
        organizationId: bot.organizationId,
        botId: bot.id,
        uploadedByUserId: scope.userId,
        mimeType: 'image/png',
        sizeBytes: 10,
        name: 'shot.png',
      },
      'png',
    );
    uploads.push(created);
    return created;
  };
  return {
    handler,
    turns,
    goals,
    loops,
    bot,
    approvals,
    card,
    questions,
    asked,
    forms,
    filling,
    stream,
    upload,
  };
}

const send = (
  handler: SendBotMessageCommandHandler,
  botId: string,
  timeZone: string | null = null,
  credentialScopes: Scope[] | null = null,
  attachmentIds: string[] = [],
  content = 'Ship it',
) =>
  handler.execute(
    new SendBotMessageCommand({
      scope,
      botId,
      content,
      attachmentIds,
      timeZone,
      credentialScopes,
      steer: false,
    }),
  );

describe('SendBotMessageCommandHandler', () => {
  it('queues a turn on the bot’s provider and default model, with the message first', async () => {
    const { handler, turns, bot } = setup();
    await send(handler, bot.id);
    const [turn, message] = vi.mocked(turns.enqueue).mock.calls[0];
    expect(turn).toMatchObject({
      status: 'queued',
      provider: 'glm',
      model: botDefaultModel('glm').id,
    });
    expect(message).toMatchObject({
      role: 'user',
      content: 'Ship it',
      position: 0,
      turnId: turn.id,
    });
  });

  it('keeps the sender’s time zone on the turn, so the bot is told their time', async () => {
    const { handler, turns, bot } = setup();
    await send(handler, bot.id, 'Europe/Madrid');
    const [turn] = vi.mocked(turns.enqueue).mock.calls[0];
    expect(turn.timeZone).toBe('Europe/Madrid');
  });

  it('keeps the scopes of the token it was sent with, so the turn reaches no further', async () => {
    const { handler, turns, bot } = setup();
    await send(handler, bot.id, null, ['bots:write']);
    const [turn] = vi.mocked(turns.enqueue).mock.calls[0];
    expect(turn.credentialScopes).toEqual(['bots:write']);
  });

  it('refuses with BOTS_013 when the workspace has no key for the provider, queuing nothing', async () => {
    const { handler, turns, bot } = setup({ key: false });
    await expect(send(handler, bot.id)).rejects.toMatchObject({ code: 'BOTS_013' });
    expect(turns.enqueue).not.toHaveBeenCalled();
  });

  it('refuses with BOTS_011 on a server with no sealing key', async () => {
    const { handler, turns, bot } = setup({ sealer: false });
    await expect(send(handler, bot.id)).rejects.toMatchObject({ code: 'BOTS_011' });
    expect(turns.enqueue).not.toHaveBeenCalled();
  });

  it('carries your images on the message, in the order you attached them', async () => {
    const { handler, turns, bot, upload } = setup({ provider: 'anthropic' });
    const [first, second] = [upload(), upload()];
    await send(handler, bot.id, null, null, [second.id, first.id]);
    const [, message] = vi.mocked(turns.enqueue).mock.calls[0];
    expect(message.attachments.map((attachment) => attachment.id)).toEqual([second.id, first.id]);
    expect(message.attachments[0]).toEqual({
      id: second.id,
      mimeType: 'image/png',
      sizeBytes: 10,
      name: 'shot.png',
    });
  });

  it('refuses images to a bot whose model reads none with BOTS_028, queuing nothing', async () => {
    const { handler, turns, bot, upload } = setup({ provider: 'glm' });
    await expect(send(handler, bot.id, null, null, [upload().id])).rejects.toMatchObject({
      code: 'BOTS_028',
    });
    expect(turns.enqueue).not.toHaveBeenCalled();
  });

  it('refuses an image that is not this bot’s with BOTS_026, queuing nothing', async () => {
    const { handler, turns, bot } = setup({ provider: 'openai' });
    await expect(send(handler, bot.id, null, null, [randomUUID()])).rejects.toMatchObject({
      code: 'BOTS_026',
    });
    expect(turns.enqueue).not.toHaveBeenCalled();
  });

  it('answers BOTS_027 when the claim refuses an image: sent, someone else’s, or too old', async () => {
    const { handler, turns, bot, upload } = setup({ provider: 'chatgpt' });
    turns.enqueue.mockResolvedValueOnce('attachments_taken');
    await expect(send(handler, bot.id, null, null, [upload().id])).rejects.toMatchObject({
      code: 'BOTS_027',
    });
  });

  it('expires the card the bot is waiting on: nobody decided, and an open chat is told', async () => {
    const { handler, bot, approvals, card, stream } = setup({ pending: true });
    await send(handler, bot.id);
    expect(card).toMatchObject({
      status: 'expired',
      decidedByUserId: null,
      decidedAt: CALL_AT,
    });
    expect(approvals.saveTransition).toHaveBeenCalledWith(card);
    expect(stream.publish).toHaveBeenCalledWith(bot.id, {
      type: 'approval',
      approvalId: card.id,
      status: 'expired',
    });
  });

  it('retires a card of questions the same way: unanswered, and an open chat is told', async () => {
    const { handler, bot, questions, asked, stream } = setup({ question: true });
    await send(handler, bot.id);
    expect(asked).toMatchObject({
      status: 'expired',
      answers: null,
      decidedByUserId: null,
      decidedAt: CALL_AT,
    });
    expect(questions.saveTransition).toHaveBeenCalledWith(asked);
    expect(stream.publish).toHaveBeenCalledWith(bot.id, {
      type: 'question',
      questionId: asked.id,
      status: 'expired',
    });
  });

  it('retires a form the same way: nothing sent, and an open chat is told', async () => {
    const { handler, bot, forms, filling, stream } = setup({ form: true });
    await send(handler, bot.id);
    expect(filling).toMatchObject({
      status: 'expired',
      values: null,
      decidedByUserId: null,
      decidedAt: CALL_AT,
    });
    expect(forms.saveTransition).toHaveBeenCalledWith(filling);
    expect(stream.publish).toHaveBeenCalledWith(bot.id, {
      type: 'form',
      formId: filling.id,
      status: 'expired',
    });
  });

  it('announces nothing when a decision moved the card first', async () => {
    const { handler, bot, stream } = setup({ pending: true, lost: true });
    await send(handler, bot.id);
    expect(stream.publish).not.toHaveBeenCalledWith(
      bot.id,
      expect.objectContaining({ type: 'approval' }),
    );
  });

  it('announces nothing when the questions were answered first', async () => {
    const { handler, bot, stream } = setup({ question: true, lost: true });
    await send(handler, bot.id);
    expect(stream.publish).not.toHaveBeenCalledWith(
      bot.id,
      expect.objectContaining({ type: 'question' }),
    );
  });

  it('queues a /goal <condition> with its goal, set on that turn with its reach', async () => {
    const { handler, turns, bot } = setup();
    await send(handler, bot.id, 'Europe/Madrid', ['bots:write'], [], '/goal pnpm test exits 0');
    expect(turns.enqueue).not.toHaveBeenCalled();
    const [turn, message, goal] = vi.mocked(turns.enqueueWithGoal).mock.calls[0];
    expect(message.content).toBe('/goal pnpm test exits 0');
    expect(goal).toMatchObject({
      botId: bot.id,
      originTurnId: turn.id,
      objective: 'pnpm test exits 0',
      credentialScopes: ['bots:write'],
      timeZone: 'Europe/Madrid',
    });
  });

  it('cancels the continuation the goal a /goal replaced left waiting', async () => {
    const replaced = BotGoalEntity.set({
      organizationId: 'org-1',
      botId: 'bot-1',
      originTurnId: 'turn-0',
      objective: 'Triage the bugs',
      tokenBudget: null,
      credentialScopes: null,
      timeZone: null,
    });
    const { handler, goals, bot } = setup({ replaced });
    await send(handler, bot.id, null, null, [], '/goal Ship it');
    expect(goals.cancelWaiting).toHaveBeenCalledWith(replaced, expect.anything());
  });

  it('sets no goal for any other message', async () => {
    const { handler, turns, goals, bot } = setup();
    await send(handler, bot.id);
    expect(turns.enqueueWithGoal).not.toHaveBeenCalled();
    expect(goals.cancelWaiting).not.toHaveBeenCalled();
  });

  it('queues a /loop with its loop, set on that turn with its interval and reach', async () => {
    const { handler, turns, bot } = setup();
    await send(handler, bot.id, 'Europe/Madrid', ['bots:write'], [], '/loop 5m check the deploy');
    expect(turns.enqueue).not.toHaveBeenCalled();
    const [turn, message, loop] = vi.mocked(turns.enqueueWithLoop).mock.calls[0];
    expect(message.content).toBe('/loop 5m check the deploy');
    expect(loop).toMatchObject({
      botId: bot.id,
      originTurnId: turn.id,
      prompt: 'check the deploy',
      intervalMinutes: 5,
      credentialScopes: ['bots:write'],
      timeZone: 'Europe/Madrid',
      nextRunAt: CALL_CLOCK.now().add(Duration.minutes(5)).toDate(),
    });
  });

  it('cancels the run the loop a /loop replaced left waiting', async () => {
    const replacedLoop = BotLoopEntity.set(
      {
        organizationId: 'org-1',
        botId: 'bot-1',
        originTurnId: 'turn-0',
        prompt: 'watch PR 42',
        intervalMinutes: null,
        credentialScopes: null,
        timeZone: null,
      },
      new Date(),
    );
    const { handler, loops, goals, bot } = setup({ replacedLoop });
    await send(handler, bot.id, null, null, [], '/loop 10m check CI');
    expect(loops.cancelWaiting).toHaveBeenCalledWith(replacedLoop, expect.anything());
    expect(goals.cancelWaiting).not.toHaveBeenCalled();
  });

  // What breaks this: `/goal clear` typed through the API queuing a turn that
  // spends a model call to say the goal is cleared, without clearing it; a
  // `/loop` with an interval out of range running as a loop of its words.
  it('refuses /goal alone, /goal clear, /loop stop, a bad interval and /usage with a generic 400, queuing nothing', async () => {
    const { handler, turns, bot } = setup();
    for (const content of ['/goal', '/goal clear', '/loop stop', '/loop 0m x', '/usage']) {
      await expect(send(handler, bot.id, null, null, [], content)).rejects.toMatchObject({
        code: 'GENERIC.ARGUMENT_INVALID',
      });
    }
    expect(turns.enqueue).not.toHaveBeenCalled();
    expect(turns.enqueueWithGoal).not.toHaveBeenCalled();
    expect(turns.enqueueWithLoop).not.toHaveBeenCalled();
  });
});
