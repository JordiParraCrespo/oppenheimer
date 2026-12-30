import { describe, expect, it } from 'vitest';
import { BotFollowUpMapper } from '../database/bot-follow-up.mapper';
import { BotFormMapper } from '../database/bot-form.mapper';
import { BotGoalMapper } from '../database/bot-goal.mapper';
import { BotLoopMapper } from '../database/bot-loop.mapper';
import { BotQuestionMapper } from '../database/bot-question.mapper';

/**
 * The scopes a row was written under, as its entity reads them. What breaks
 * this: null (a person's own sign-in, no limit) read as an empty list, or a
 * credential's list read as null, which would lift the credential's limit.
 */
const at = new Date('2026-12-30T10:00:00Z');
const row = {
  id: 'row-1',
  createdAt: at,
  updatedAt: at,
  organizationId: 'org-1',
  botId: 'bot-1',
  turnId: 'turn-1',
  originTurnId: 'turn-1',
  conversationId: 'conversation-1',
};

/** What each kind of row needs besides, for its entity to be one. */
const FOLLOW_UP = {
  ...row,
  target: 'the release',
  condition: null,
  status: 'active',
  looks: 0,
  nextCheckAt: at,
  lastVerifiedState: null,
  lastVerifiedAt: null,
  evidence: null,
  endedAt: null,
};
const GOAL = { ...row, objective: 'Ship it', limit: null, continuations: 0, tokenBudget: null };
const LOOP = { ...row, prompt: 'Look again', intervalMinutes: null, runs: 0 };
const QUESTION = {
  ...row,
  questions: [
    {
      header: 'Color',
      question: 'Which color?',
      multiSelect: false,
      options: [
        { label: 'Red', description: 'Warm' },
        { label: 'Blue', description: 'Cold' },
      ],
    },
  ],
  summary: 'Which color?',
  status: 'waiting',
};
const FORM = {
  ...row,
  spec: { title: 'Release', fields: [{ id: 'version', kind: 'text', label: 'Version' }] },
  summary: 'Release',
  status: 'waiting',
};

/** A mapper's answer for a stored row of its kind. */
const read = <R, T>(mapper: { toDomain(record: R): T }, record: object): T =>
  mapper.toDomain(record as R);

type Stored = string[] | null;

describe('the scopes a stored row was written under', () => {
  it.each([
    [
      'a check back',
      (credentialScopes: Stored) =>
        read(new BotFollowUpMapper(), { ...FOLLOW_UP, credentialScopes }).credentialScopes,
    ],
    [
      'a goal',
      (credentialScopes: Stored) =>
        read(new BotGoalMapper(), { ...GOAL, credentialScopes }).credentialScopes,
    ],
    [
      'a loop',
      (credentialScopes: Stored) =>
        read(new BotLoopMapper(), { ...LOOP, credentialScopes }).credentialScopes,
    ],
    [
      'a question',
      (decidedWithScopes: Stored) =>
        read(new BotQuestionMapper(), { ...QUESTION, decidedWithScopes }).decidedWithScopes,
    ],
    [
      'a form',
      (decidedWithScopes: Stored) =>
        read(new BotFormMapper(), { ...FORM, decidedWithScopes }).decidedWithScopes,
    ],
  ])('%s keeps null apart from a list, and drops a scope that was retired', (_name, scopesOf) => {
    expect(scopesOf(null)).toBeNull();
    expect(scopesOf([])).toEqual([]);
    expect(scopesOf(['tasks:read', 'retired:scope'])).toEqual(['tasks:read']);
  });
});
