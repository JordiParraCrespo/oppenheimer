import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { botMemoryFactRepositoryFake } from '../../../bots/__tests__/bots-ports.spec-support';
import { BotMemoryFactEntity } from '../../../bots/domain/memory/bot-memory-fact.entity';
import { BotSkillEntity } from '../../../bots/domain/skills/bot-skill.entity';
import {
  botConversationSummaryRepositoryFake,
  botMessageRepositoryFake,
  botTurnRepositoryFake,
  botUsageRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { botOf } from '../../__tests__/bot-entities.spec-support';
import {
  botCompletionResolverFake,
  botModelAccessResolverFake,
  botOwnerScopeResolverFake,
  botPermissionsResolverFake,
} from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { BOT_SKILL_NUDGE_AFTER_STEPS } from '../../domain/skills/bot-skill-learning.policy';
import { BOT_SKILL_REVIEW_INTERVAL_MS } from '../../domain/skills/bot-skill-review.policy';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotDreamResolver } from '../memory/bot-dream.resolver';
import { BotSkillCurationResolver } from '../skills/bot-skill-curation.resolver';
import { BotSkillReviewResolver } from '../skills/bot-skill-review.resolver';
import type { BotModelTarget } from '../turns/bot-model-access.resolver';

/**
 * The jobs a bot runs on what it knows, while nobody waits: its dream and its
 * skills' curation, each one model call.
 */

const target: BotModelTarget = { provider: 'glm', model: 'glm-5', apiKey: 'key' };
const access = () =>
  botModelAccessResolverFake({
    findBot: async () => botOf({ learnAutomatically: true, permission: 'full' }),
    ownModel: async () => target,
  });

describe('BotDreamResolver', () => {
  // What breaks this: a note the dream adds dated by another clock than the
  // rest of the dream, or one it only tidied losing the day it was learned.
  it('dates a note it adds by the clock, and one it rewrites by the fact it came from', async () => {
    const learned = new Date('2026-11-01T08:00:00Z');
    const fact = BotMemoryFactEntity.create({
      id: 'fact-1',
      createdAt: learned,
      props: {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        content: 'Deploys on Fridays',
        source: 'bot',
        tier: 'profile',
        scope: 'bot',
      },
    });
    const clock = new FakeClock(CALL_CLOCK.now());
    const complete = vi.fn(async () => {
      clock.advance(Duration.minutes(1));
      return JSON.stringify({
        notes: [
          { content: 'Deploys on Friday', tier: 'profile', memory: 'general', from: ['n1'] },
          { content: 'Prefers short answers', tier: 'profile', memory: 'general', from: [] },
        ],
        summary: 'Tidied one note.',
      });
    });
    const model = access();
    const resolver = new BotDreamResolver(
      model,
      botCompletionResolverFake({ complete }),
      botMemoryFactRepositoryFake({ findAllForTurn: async () => [fact] }),
      botConversationSummaryRepositoryFake({ findForBot: async () => None }),
      botMessageRepositoryFake({ findRecent: async () => [] }),
      clock,
    );

    const write = await resolver.dream(testId('org-1'), testId('bot-1'), false);

    expect(model.ownModel).toHaveBeenCalledWith('org-1', 'bot-1', CALL_AT);
    expect(write?.facts.map((each) => [each.content, each.createdAt])).toEqual([
      ['Deploys on Friday', learned],
      ['Prefers short answers', CALL_AT],
    ]);
  });
});

describe('BotSkillCurationResolver', () => {
  function skill(name: string, lastUsedAt: Date): BotSkillEntity {
    return BotSkillEntity.create({
      id: `id-${name}`,
      createdAt: new Date('2026-09-01T00:00:00Z'),
      props: {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        name,
        description: `How to ${name}.`,
        body: `Steps for ${name}.`,
        userInvocable: true,
        modelInvocable: true,
        source: 'bot',
        pinned: false,
        archivedAt: null,
        lastUsedAt,
        revision: 1,
      },
    });
  }

  // What breaks this: the skills judged unused at one instant and the key for
  // the merge chosen at another, or an archived skill offered to the merge.
  it('finds the unused and asks for merges among the rest, at the instant it is given', async () => {
    const complete = vi.fn(async () => JSON.stringify({ merges: [] }));
    const model = access();
    const resolver = new BotSkillCurationResolver(
      model,
      botCompletionResolverFake({ complete }),
      botOwnerScopeResolverFake({
        resolve: async () => emptyScope(testId('user-1'), testId('org-1')),
      }),
      botPermissionsResolverFake({ forBot: async () => NO_PERMISSIONS }),
      queryBusFake(async () => [
        skill('deploy', CALL_AT),
        skill('release', CALL_AT),
        skill('stale', new Date('2026-09-02T00:00:00Z')),
      ]),
    );

    const curation = await resolver.curate(testId('org-1'), testId('bot-1'), CALL_AT);

    expect(curation?.unused.map((each) => each.name)).toEqual(['stale']);
    expect(model.ownModel).toHaveBeenCalledWith('org-1', 'bot-1', CALL_AT);
    expect(complete).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.not.stringContaining('stale') }),
      { organizationId: 'org-1', botId: 'bot-1', purpose: 'skill_curation' },
    );
  });
});

describe('BotSkillReviewResolver', () => {
  const steps = Array.from({ length: BOT_SKILL_NUDGE_AFTER_STEPS }, (_, index) => ({
    callId: `call-${index}`,
    name: 'run_host_command',
    input: {},
    output: 'ok',
    isError: false,
    sessionId: null,
    subagents: null,
    allowedBy: null,
    mailDraft: null,
    visual: null,
    rateLimit: null,
    outcome: null,
  }));

  function reviewing(lastReviewAt: Date) {
    const turn = BotTurnEntity.queue({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      requestedByUserId: testId('user-1'),
      provider: 'glm',
      model: 'glm-5',
      effort: null,
    });
    const model = access();
    const resolver = new BotSkillReviewResolver(
      model,
      botCompletionResolverFake({ complete: async () => JSON.stringify({ action: 'none' }) }),
      botOwnerScopeResolverFake({
        resolve: async () => emptyScope(testId('user-1'), testId('org-1')),
      }),
      botPermissionsResolverFake({ forBot: async () => NO_PERMISSIONS }),
      queryBusFake(async () => []),
      botTurnRepositoryFake({ findForRun: async () => Some(turn) }),
      botMessageRepositoryFake({
        findConversation: async () => [
          BotMessageEntity.createNew({
            organizationId: testId('org-1'),
            botId: testId('bot-1'),
            turnId: turn.id,
            role: 'activity',
            content: '',
            steps,
            position: 0,
          }),
        ],
      }),
      botUsageRepositoryFake({ lastCallAt: async () => lastReviewAt }),
      CALL_CLOCK,
    );
    return { model, review: () => resolver.review(testId('org-1'), testId('bot-1'), turn.id) };
  }

  // What breaks this: a review after every turn, each a model call the workspace pays for.
  it('asks the model only once the spacing since the last review has passed', async () => {
    const spaced = CALL_CLOCK.now().subtract(Duration.milliseconds(BOT_SKILL_REVIEW_INTERVAL_MS));

    const early = reviewing(spaced.add(Duration.milliseconds(1)).toDate());
    await early.review();
    expect(early.model.ownModel).not.toHaveBeenCalled();

    const due = reviewing(spaced.toDate());
    await due.review();
    expect(due.model.ownModel).toHaveBeenCalledWith('org-1', 'bot-1', CALL_AT);
  });
});
