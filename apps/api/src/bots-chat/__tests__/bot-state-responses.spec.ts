import type { Type } from '@nestjs/common';
import { ModuleRef, NestContainer } from '@nestjs/core';
import { type IQuery, QueryBus } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import { BotLoopEntity } from '../domain/follow-ups/bot-loop.entity';
import { BotQuestionEntity } from '../domain/questions/bot-question.entity';
import { BotGoalResponseMapper } from '../dtos/bot-goal-response.mapper';
import { BotLoopResponseMapper } from '../dtos/bot-loop-response.mapper';
import { BotQuestionResponseMapper } from '../dtos/bot-question-response.mapper';
import { BotSuggestionResponseMapper } from '../dtos/bot-suggestion-response.mapper';
import { FindBotGoalHttpController } from '../queries/find-bot-goal/find-bot-goal.http.controller';
import { FindBotGoalQuery } from '../queries/find-bot-goal/find-bot-goal.query';
import { FindBotLoopHttpController } from '../queries/find-bot-loop/find-bot-loop.http.controller';
import { FindBotLoopQuery } from '../queries/find-bot-loop/find-bot-loop.query';
import { FindBotSuggestionHttpController } from '../queries/find-bot-suggestion/find-bot-suggestion.http.controller';
import { FindBotSuggestionQuery } from '../queries/find-bot-suggestion/find-bot-suggestion.query';
import { FindPendingBotQuestionHttpController } from '../queries/find-pending-bot-question/find-pending-bot-question.http.controller';
import { FindPendingBotQuestionQuery } from '../queries/find-pending-bot-question/find-pending-bot-question.query';

/**
 * The four answers a bot's chat polls for what is up right now: its goal, its
 * loop, a guess at your next message, and the card that waits. Each is an
 * object with one key, null when there is none, so the console never tells
 * an empty body from a failed read. What breaks it: the bare value answered
 * without its key, or a field lost, renamed or reordered. What each query
 * finds is its handler's.
 */

const BOT = testId<BotId>('11111111-1111-4111-8111-111111111111');
const scope = emptyScope(testId('user-1'), testId('org-1'));
const CREATED = new Date('2026-12-01T08:00:00.000Z');

/** The container a bus asks for its handlers. This one has none and says so. */
class NoHandlers extends ModuleRef {
  constructor() {
    super(new NestContainer());
  }
  get(): never {
    throw new Error('Nothing here is resolved from the container');
  }
  resolve(): Promise<never> {
    return Promise.reject(new Error('Nothing here is resolved from the container'));
  }
  create(): Promise<never> {
    return Promise.reject(new Error('Nothing here is created by the container'));
  }
}

/** A bus that answers `expected` for this bot, in this scope, and throws on anything else. */
function answering(expected: Type<IQuery & { scope: unknown; botId: BotId }>, answer: unknown) {
  const bus = new QueryBus(new NoHandlers());
  vi.spyOn(bus, 'execute').mockImplementation(async (query: IQuery) => {
    if (!(query instanceof expected) || query.botId !== BOT || query.scope !== scope) {
      throw new Error(`Unexpected query: ${query.constructor.name}`);
    }
    return answer;
  });
  return bus;
}

function goal(overrides: Partial<Parameters<typeof BotGoalEntity.create>[0]['props']> = {}) {
  return BotGoalEntity.create({
    id: 'goal-1',
    createdAt: CREATED,
    updatedAt: CREATED,
    props: {
      organizationId: testId('org-1'),
      botId: BOT,
      originTurnId: 'turn-1',
      objective: 'Tag every invoice',
      limit: null,
      continuations: 3,
      tokensUsed: 1_200,
      tokenBudget: 50_000,
      idleTurns: 1,
      claim: 'Not shown',
      paused: null,
      credentialScopes: null,
      timeZone: null,
      waiting: null,
      ...overrides,
    },
  });
}

describe('GET /bots/:id/goal', () => {
  const find = (answer: BotGoalEntity | null) =>
    new FindBotGoalHttpController(
      answering(FindBotGoalQuery, answer),
      new BotGoalResponseMapper(),
    ).find(scope, BOT);

  it('answers the goal, why it is paused and what it waits on', async () => {
    const at = new Date('2026-12-01T09:00:00.000Z');
    expect(
      JSON.stringify(await find(goal({ paused: { reason: 'budget', note: 'Spent', at } }))),
    ).toBe(
      '{"goal":{"id":"goal-1","objective":"Tag every invoice","continuations":3,"limit":null,"tokensUsed":1200,"tokenBudget":50000,"paused":{"reason":"budget","note":"Spent","at":"2026-12-01T09:00:00.000Z"},"createdAt":"2026-12-01T08:00:00.000Z","waiting":null}}',
    );
    expect(
      JSON.stringify(await find(goal({ waiting: { system: 'Gmail', resetAt: at }, limit: 12 }))),
    ).toBe(
      '{"goal":{"id":"goal-1","objective":"Tag every invoice","continuations":3,"limit":12,"tokensUsed":1200,"tokenBudget":50000,"paused":null,"createdAt":"2026-12-01T08:00:00.000Z","waiting":{"system":"Gmail","until":"2026-12-01T09:00:00.000Z"}}}',
    );
  });

  it('answers null under its key when the bot has none', async () => {
    expect(JSON.stringify(await find(null))).toBe('{"goal":null}');
  });
});

describe('GET /bots/:id/loop', () => {
  const find = (answer: BotLoopEntity | null) =>
    new FindBotLoopHttpController(
      answering(FindBotLoopQuery, answer),
      new BotLoopResponseMapper(),
    ).find(scope, BOT);

  it('answers the loop, the message that set it counted as its first run', async () => {
    const loop = BotLoopEntity.create({
      id: 'loop-1',
      createdAt: CREATED,
      updatedAt: CREATED,
      props: {
        organizationId: testId('org-1'),
        botId: BOT,
        originTurnId: 'turn-1',
        prompt: 'Check the deploy',
        intervalMinutes: 30,
        runs: 2,
        nextRunAt: new Date('2026-12-01T09:00:00.000Z'),
        expiresAt: new Date('2026-12-08T08:00:00.000Z'),
        credentialScopes: null,
        timeZone: null,
      },
    });
    expect(JSON.stringify(await find(loop))).toBe(
      '{"loop":{"id":"loop-1","prompt":"Check the deploy","intervalMinutes":30,"runs":3,"nextRunAt":"2026-12-01T09:00:00.000Z","expiresAt":"2026-12-08T08:00:00.000Z","createdAt":"2026-12-01T08:00:00.000Z"}}',
    );
  });

  it('answers null under its key when the bot has none', async () => {
    expect(JSON.stringify(await find(null))).toBe('{"loop":null}');
  });
});

describe('GET /bots/:id/suggestion', () => {
  const find = (answer: string | null) =>
    new FindBotSuggestionHttpController(
      answering(FindBotSuggestionQuery, answer),
      new BotSuggestionResponseMapper(),
    ).find(scope, BOT);

  it('answers the guess, or null under its key when there is none', async () => {
    expect(JSON.stringify(await find('Run the tests'))).toBe('{"suggestion":"Run the tests"}');
    expect(JSON.stringify(await find(null))).toBe('{"suggestion":null}');
  });
});

describe('GET /bots/:id/question', () => {
  const find = (answer: BotQuestionEntity | null) =>
    new FindPendingBotQuestionHttpController(
      answering(FindPendingBotQuestionQuery, answer),
      new BotQuestionResponseMapper(),
    ).find(scope, BOT);

  it('answers the card that waits, with its questions and options', async () => {
    const card = BotQuestionEntity.create({
      id: 'question-1',
      createdAt: CREATED,
      updatedAt: CREATED,
      props: {
        organizationId: testId('org-1'),
        botId: BOT,
        turnId: 'turn-1',
        questions: [
          {
            header: 'Scope',
            question: 'Which package?',
            multiSelect: false,
            options: [
              { label: 'api', description: 'The control plane' },
              { label: 'web', description: null },
            ],
          },
        ],
        summary: 'Which package?',
        status: 'pending',
        answers: null,
        note: null,
        decidedByUserId: null,
        decidedWithScopes: null,
        decidedAt: null,
      },
    });
    expect(JSON.stringify(await find(card))).toBe(
      '{"question":{"id":"question-1","turnId":"turn-1","questions":[{"header":"Scope","question":"Which package?","multiSelect":false,"options":[{"label":"api","description":"The control plane"},{"label":"web","description":null}]}],"summary":"Which package?","status":"pending","answers":null,"note":null,"decidedAt":null,"createdAt":"2026-12-01T08:00:00.000Z"}}',
    );
  });

  it('answers null under its key when none waits', async () => {
    expect(JSON.stringify(await find(null))).toBe('{"question":null}');
  });
});
