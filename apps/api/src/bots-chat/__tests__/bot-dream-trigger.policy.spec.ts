import { Some } from 'oxide.ts';
import type { BotRepositoryPort } from '../../bots/database/bot.repository.port';
import type { BotSkillRepositoryPort } from '../../bots/database/bot-skill.repository.port';
import { BotDreamTriggerPolicy } from '../application/bot-dream-trigger.policy';
import type { BotMemoryDreamRepositoryPort } from '../database/bot-memory-dream.repository.port';
import type { BotTurnEntity } from '../domain/bot-turn.entity';

/**
 * What a turn's end asks about the bot's skills. What breaks this: every turn
 * of a bot reading all its skills, bodies included, on a day its curation is
 * already claimed; or a due curation no longer asked about.
 */
describe('BotDreamTriggerPolicy', () => {
  const turn = { id: 'turn-1', organizationId: 'org-1', botId: 'bot-1' } as BotTurnEntity;

  function afterTurn(due: boolean) {
    const findAllForTurn = vi.fn(async () => []);
    const policy = new BotDreamTriggerPolicy(
      {
        findForTurn: async () => Some({ learnAutomatically: true }),
      } as unknown as BotRepositoryPort,
      {
        isCurationDue: async () => due,
        weigh: async () => ({ lastDreamAt: new Date(), writesSince: 0 }),
      } as unknown as BotMemoryDreamRepositoryPort,
      { findAllForTurn } as unknown as BotSkillRepositoryPort,
    );
    return { run: () => policy.afterTurn(turn, null), findAllForTurn };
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
