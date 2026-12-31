import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { BotApprovalMapper } from '../database/bot-approval.mapper';
import { BotApprovalOrmEntity } from '../database/bot-approval.orm-entity';
import { BotFollowUpMapper } from '../database/bot-follow-up.mapper';
import { BotFollowUpOrmEntity } from '../database/bot-follow-up.orm-entity';
import { BotFormMapper } from '../database/bot-form.mapper';
import { BotFormOrmEntity } from '../database/bot-form.orm-entity';
import { BotGoalMapper } from '../database/bot-goal.mapper';
import { BotGoalOrmEntity } from '../database/bot-goal.orm-entity';
import { BotLoopMapper } from '../database/bot-loop.mapper';
import { BotLoopOrmEntity } from '../database/bot-loop.orm-entity';
import { BotQuestionMapper } from '../database/bot-question.mapper';
import { BotQuestionOrmEntity } from '../database/bot-question.orm-entity';
import { BotTurnMapper } from '../database/bot-turn.mapper';
import { BotTurnOrmEntity } from '../database/bot-turn.orm-entity';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { causeOf } from '../domain/messages/bot-step-cause.policy';
import { checkBackOf } from '../infrastructure/bot-check-back-payload.util';
import { BotSubscriptionMapper } from '../modules/work/database/bot-subscription.mapper';
import { BotSubscriptionOrmEntity } from '../modules/work/database/bot-subscription.orm-entity';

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
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('bot-1'),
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

const APPROVAL = {
  ...row,
  tool: 'start_session',
  input: {},
  summary: 'Start it',
  status: 'pending',
};
const SUBSCRIPTION = {
  ...row,
  resourceKind: 'session',
  resourceId: 'session-1',
  purpose: null,
  until: 'closed',
  watchedTurn: null,
  lastTurn: null,
  lastState: null,
  wakes: 0,
  version: 1,
};
const TURN = { ...row, status: 'queued', model: 'glm-5', lane: 'owner', chainDepth: 0 };

/** The stored row of a kind, whose columns the compiler holds `fields` to. */
const stored = <R extends object>(Row: new () => R, fields: Partial<R>): R =>
  Object.assign(new Row(), fields);

type Stored = string[] | null;

describe('the scopes a stored row was written under', () => {
  it.each([
    [
      'a follow-up',
      (credentialScopes: Stored) =>
        new BotFollowUpMapper().toDomain(
          stored(BotFollowUpOrmEntity, { ...FOLLOW_UP, credentialScopes }),
        ).credentialScopes,
    ],
    [
      'a goal',
      (credentialScopes: Stored) =>
        new BotGoalMapper().toDomain(stored(BotGoalOrmEntity, { ...GOAL, credentialScopes }))
          .credentialScopes,
    ],
    [
      'a loop',
      (credentialScopes: Stored) =>
        new BotLoopMapper().toDomain(stored(BotLoopOrmEntity, { ...LOOP, credentialScopes }))
          .credentialScopes,
    ],
    [
      'a question',
      (decidedWithScopes: Stored) =>
        new BotQuestionMapper().toDomain(
          stored(BotQuestionOrmEntity, { ...QUESTION, decidedWithScopes }),
        ).decidedWithScopes,
    ],
    [
      'a form',
      (decidedWithScopes: Stored) =>
        new BotFormMapper().toDomain(stored(BotFormOrmEntity, { ...FORM, decidedWithScopes }))
          .decidedWithScopes,
    ],
    [
      'an approval',
      (decidedWithScopes: Stored) =>
        new BotApprovalMapper().toDomain(
          stored(BotApprovalOrmEntity, { ...APPROVAL, decidedWithScopes }),
        ).decidedWithScopes,
    ],
    [
      'a subscription',
      (credentialScopes: Stored) =>
        new BotSubscriptionMapper().toDomain(
          stored(BotSubscriptionOrmEntity, { ...SUBSCRIPTION, credentialScopes }),
        ).credentialScopes,
    ],
    [
      'a turn',
      (credentialScopes: Stored) =>
        new BotTurnMapper().toDomain(stored(BotTurnOrmEntity, { ...TURN, credentialScopes }))
          .credentialScopes,
    ],
    [
      'a check back’s job',
      (credentialScopes: Stored) => {
        const read = checkBackOf({
          ...row,
          chainId: 'turn-1',
          about: 'the release',
          chainStartedAt: at.toISOString(),
          at: at.toISOString(),
          step: 1,
          credentialScopes,
        });
        if (!read) throw new Error('the payload did not read as a check back');
        return read.credentialScopes;
      },
    ],
  ])('%s keeps null apart from a list, and drops a scope that was retired', (_name, scopesOf) => {
    expect(scopesOf(null)).toBeNull();
    expect(scopesOf([])).toEqual([]);
    expect(scopesOf(['tasks:read', 'retired:scope'])).toEqual(['tasks:read']);
  });
});

describe('a stored word this build does not know', () => {
  // What breaks this: the word reaches the API's answer, outside its contract.
  it('reads as no reach for an approval', () => {
    const reachOf = (reach: string) =>
      new BotApprovalMapper().toDomain(stored(BotApprovalOrmEntity, { ...APPROVAL, reach })).reach;
    expect(reachOf('subject')).toBe('subject');
    expect(reachOf('everywhere')).toBeNull();
  });

  it('reads as no code for why an approval asks, and keeps one it knows', () => {
    const causeRead = (reviewCause: BotApprovalOrmEntity['reviewCause']) =>
      new BotApprovalMapper().toDomain(
        stored(BotApprovalOrmEntity, { ...APPROVAL, result: null, reviewCause }),
      );
    const known = causeOf('rulePaused', { rule: 'Ask before prod' });
    const read = causeRead(known);
    expect(read.reviewCause).toEqual(known);
    expect(new BotApprovalMapper().toPersistence(read).reviewCause).toEqual(known);
    // A NUL a rule carries would fail the insert.
    const dirty = causeRead(causeOf('rulePaused', { rule: 'Ask\u0000 first' }));
    expect(JSON.stringify(new BotApprovalMapper().toPersistence(dirty).reviewCause)).not.toContain(
      'u0000',
    );
    const noted = BotApprovalEntity.request({
      ...{
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        turnId: 'turn-1',
        tool: 't',
        input: {},
        summary: 's',
      },
      because: causeOf('autoLeft', { reason: 'Ask\u0000 first' }),
    });
    expect(new BotApprovalMapper().toPersistence(noted).reviewNote).toBe(
      'Auto left this to you: Ask first',
    );
    expect(causeRead({ ...known, code: 'from_later' as 'rulePaused' }).reviewCause).toBeNull();
    expect(causeRead(null).reviewCause).toBeNull();
  });

  it('reads as no contact for a turn', () => {
    const contactOf = (contact: string) =>
      new BotTurnMapper().toDomain(
        stored(BotTurnOrmEntity, { ...TURN, origin: 'whatsapp', contact }),
      ).contact;
    expect(contactOf('group')).toBe('group');
    expect(contactOf('pigeon')).toBeNull();
  });

  it('reads as no last state for a subscription', () => {
    const lastStateOf = (lastState: string) =>
      new BotSubscriptionMapper().toDomain(
        stored(BotSubscriptionOrmEntity, { ...SUBSCRIPTION, lastTurn: 1, lastState }),
      ).lastState;
    expect(lastStateOf('completed')).toBe('completed');
    expect(lastStateOf('levitating')).toBeNull();
  });
});

// What breaks these: a job with no bot or workspace run as one, its queries
// matching nothing or throwing on every retry.
describe('a queued job’s payload', () => {
  const look = {
    ...row,
    chainId: 'turn-1',
    about: 'the release',
    chainStartedAt: at.toISOString(),
    at: at.toISOString(),
    step: 1,
  };
  const job = {
    followUpId: 'follow-up-1',
    organizationId: 'org-1',
    step: 0,
    kind: 'look',
    at: at.toISOString(),
  };

  it.each([
    ['no bot', { botId: undefined }],
    ['an empty bot', { botId: '' }],
    ['no workspace', { organizationId: undefined }],
    ['an empty workspace', { organizationId: '' }],
  ])('is no check back with %s', (_, missing) => {
    expect(checkBackOf(look)).toMatchObject({ botId: 'bot-1', organizationId: 'org-1' });
    expect(checkBackOf({ ...look, ...missing })).toBeNull();
  });

  it('is no follow-up’s job with no workspace', () => {
    const mapper = new BotFollowUpMapper();
    expect(mapper.toJob(job)).toMatchObject({ followUpId: 'follow-up-1', organizationId: 'org-1' });
    expect(mapper.toJob({ ...job, organizationId: undefined })).toBeNull();
  });
});
