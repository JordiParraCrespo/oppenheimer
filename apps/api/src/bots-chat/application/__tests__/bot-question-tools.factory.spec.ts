/**
 * `ask_user`. What breaks this: questions stored as an
 * approval, which a yes would try to run; a second card raised while one
 * waits, of either kind, leaving the person two things to answer; the tool
 * offered on a turn nobody is waiting on.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  botQuestionRepositoryFake,
  botStreamFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { codedReason } from '../../__tests__/coded-reason.spec-support';
import type { BotQuestionRepositoryPort } from '../../database/bot-question.repository.port';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import type { BotQuestionEntity } from '../../domain/questions/bot-question.entity';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import { BotQuestionToolsFactory } from '../questions/bot-question-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

const QUESTIONS = {
  questions: [
    {
      header: 'Repo',
      question: 'Which repository?',
      options: [{ label: 'acme/api' }, { label: 'acme/web', description: 'The console' }],
    },
    { question: 'By when?', options: [{ label: 'Today' }, { label: 'This week' }] },
  ],
};

function setup(stored: 'inserted' | { waiting: string } = 'inserted') {
  const questions = {
    insertPending: vi.fn<BotQuestionRepositoryPort['insertPending']>(async () => stored),
  } satisfies Partial<BotQuestionRepositoryPort>;
  const stream = botStreamFake({ publish: async () => undefined });
  const approvals = { request: vi.fn<BotApprovalRequesterPort['request']>() };
  const factory = new BotQuestionToolsFactory(botQuestionRepositoryFake(questions), stream);
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'UTC',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };
  const [askUser] = factory.definitions();
  const call = (input: unknown) =>
    askUser.bind(context).run(input, { signal: new AbortController().signal });
  return { questions, stream, approvals, askUser, call };
}

describe('BotQuestionToolsFactory', () => {
  it('puts the questions on a card of their own, never an approval, and ends the turn', async () => {
    const { questions, stream, approvals, call } = setup();
    const result = await call(QUESTIONS);
    const card = questions.insertPending.mock.calls[0][0] as BotQuestionEntity;
    expect(card).toMatchObject({
      botId: 'bot-1',
      turnId: 'turn-1',
      status: 'pending',
      summary: 'Which repository? (+1 more)',
    });
    expect(card.questions[1]).toEqual({
      header: null,
      question: 'By when?',
      multiSelect: false,
      options: [
        { label: 'Today', description: null },
        { label: 'This week', description: null },
      ],
    });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(stream.publish).toHaveBeenCalledWith('bot-1', {
      type: 'question',
      questionId: card.id,
      status: 'pending',
    });
    expect(JSON.stringify(result)).toContain('2 questions are now on a card');
  });

  it('tells the bot to wait when a card already waits, of either kind, announcing nothing', async () => {
    const { stream, call } = setup({ waiting: 'Start Claude Code on build-02' });
    const result = await call(QUESTIONS);
    expect(JSON.stringify(result)).toContain('Start Claude Code on build-02');
    expect(JSON.stringify(result)).toContain('only one can wait at a time');
    expect(stream.publish).not.toHaveBeenCalled();
    expect(codedReason(result.data)).toBe('Another card is still waiting for an answer');
  });

  // What breaks this: a label of spaces failing as "The tool failed
  // unexpectedly", which names no cause and is written for the bot.
  it('refuses a question or an option of only spaces, naming it, before any card', async () => {
    const { questions, call } = setup();
    const [first] = QUESTIONS.questions;
    const blank = await call({
      questions: [{ ...first, options: [{ label: ' ' }, { label: 'Today' }] }],
    });
    expect(blank.isError).toBe(true);
    expect(blank.content).toContain('questions.0.options.0.label');
    const unasked = await call({ questions: [{ ...first, question: '  ' }] });
    expect(unasked.content).toContain('questions.0.question');
    expect(questions.insertPending).not.toHaveBeenCalled();
  });

  it('is offered only on a turn a person is waiting on, and never asks to be approved', () => {
    const { askUser } = setup();
    expect(askUser.attendedOnly).toBe(true);
    expect(askUser.traits.asks).toBe(false);
  });
});
