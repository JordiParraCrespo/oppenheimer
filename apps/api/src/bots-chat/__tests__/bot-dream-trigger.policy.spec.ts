import { Some } from 'oxide.ts';
import {
  botRepositoryFake,
  botSkillRepositoryFake,
} from '../../bots/__tests__/bots-ports.spec-support';
import { BotDreamTriggerPolicy } from '../application/memory/bot-dream-trigger.policy';
import { botMemoryDreamRepositoryFake } from './bot-chat-ports.spec-support';
import { botOf } from './bot-entities.spec-support';
import { sentTurn } from './bot-rows.spec-support';

/**
 * What a turn's end asks about the bot's skills. What breaks this: every turn
 * of a bot reading all its skills, bodies included, on a day its curation is
 * already claimed; or a due curation no longer asked about.
 */
describe('BotDreamTriggerPolicy', () => {
  const { turn } = sentTurn(botOf(), 'user-1', 'Remember that I deploy on Fridays');

  function afterTurn(due: boolean) {
    const skills = botSkillRepositoryFake({ findAllForTurn: async () => [] });
    const policy = new BotDreamTriggerPolicy(
      botRepositoryFake({ findForTurn: async () => Some(botOf({ learnAutomatically: true })) }),
      botMemoryDreamRepositoryFake({
        isCurationDue: async () => due,
        weigh: async () => ({ rewritable: 0, lastDreamAt: new Date(), writesSince: 0 }),
      }),
      skills,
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
});
