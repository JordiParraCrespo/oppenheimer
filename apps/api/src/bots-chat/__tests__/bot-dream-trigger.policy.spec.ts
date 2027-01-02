import { Duration } from '@oppenheimer/backend-core';
import {
  BOT_DREAM_FACTS_MIN,
  BOT_DREAM_INTERVAL_MS,
  BOT_DREAM_WRITES_MIN,
} from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import {
  botRepositoryFake,
  botSkillRepositoryFake,
} from '../../bots/__tests__/bots-ports.spec-support';
import { BotDreamTriggerPolicy } from '../application/memory/bot-dream-trigger.policy';
import type { DreamWeight } from '../database/bot-memory-dream.repository.port';
import { botMemoryDreamRepositoryFake } from './bot-chat-ports.spec-support';
import { botOf } from './bot-entities.spec-support';
import { sentTurn } from './bot-rows.spec-support';
import { CALL_AT, CALL_CLOCK } from './call-clock.spec-support';

/**
 * What a turn's end asks about the bot's skills. What breaks this: every turn
 * of a bot reading all its skills, bodies included, on a day its curation is
 * already claimed; or a due curation no longer asked about.
 */
describe('BotDreamTriggerPolicy', () => {
  const { turn } = sentTurn(botOf(), testId('user-1'), 'Remember that I deploy on Fridays');

  function afterTurn(due: boolean, weight: Partial<DreamWeight> = {}) {
    const skills = botSkillRepositoryFake({ findAllForTurn: async () => [] });
    const policy = new BotDreamTriggerPolicy(
      botRepositoryFake({ findForTurn: async () => Some(botOf({ learnAutomatically: true })) }),
      botMemoryDreamRepositoryFake({
        isCurationDue: async () => due,
        stageDream: async () => true,
        weigh: async () => ({ rewritable: 0, lastDreamAt: CALL_AT, writesSince: 0, ...weight }),
      }),
      skills,
      CALL_CLOCK,
    );
    return { run: () => policy.afterTurn(turn, null), findAllForTurn: skills.findAllForTurn };
  }

  it('reads the bot’s skills only when their curation is due', async () => {
    const claimed = afterTurn(false);
    await claimed.run();
    expect(claimed.findAllForTurn).not.toHaveBeenCalled();

    const due = afterTurn(true);
    await due.run();
    expect(due.findAllForTurn).toHaveBeenCalledWith('org-1', 'bot-1');
  });

  // What breaks this: a dream staged by another clock than the one that says a day has passed.
  it('stages a dream once a day has passed since the last one', async () => {
    const owed = {
      rewritable: BOT_DREAM_FACTS_MIN,
      writesSince: BOT_DREAM_WRITES_MIN,
    };
    const dayAgo = CALL_CLOCK.now().subtract(Duration.milliseconds(BOT_DREAM_INTERVAL_MS));
    const lessThanADayAgo = dayAgo.add(Duration.milliseconds(1));
    expect(await afterTurn(false, { ...owed, lastDreamAt: dayAgo.toDate() }).run()).toBe(true);
    expect(await afterTurn(false, { ...owed, lastDreamAt: lessThanADayAgo.toDate() }).run()).toBe(
      false,
    );
  });
});
