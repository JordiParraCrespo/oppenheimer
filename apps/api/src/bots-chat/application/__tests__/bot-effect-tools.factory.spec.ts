/**
 * `play_effect`. What breaks this: an effect the console cannot play
 * reaching the chat (the step would land and nothing would show), or a turn
 * that fires effects without end over the person's screen.
 */
import { emptyScope } from '@oppenheimer/backend-authz';
import { EFFECTS_PER_TURN } from '../../domain/bot-effect.policy';
import { NO_PERMISSIONS } from '../../domain/bot-tool-permission.policy';
import { BotTurnBudget } from '../../domain/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../bot-approval-requester.port';
import { BotEffectToolsFactory } from '../bot-effect-tools.factory';
import type { BotToolContext } from '../bot-tool.factory';

function setup() {
  const context: BotToolContext = {
    owner: emptyScope('owner-1', 'org-1'),
    organizationId: 'org-1',
    botId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'UTC',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
    budget: new BotTurnBudget(),
    credentialScopes: null,
  };
  const [playEffect] = new BotEffectToolsFactory().definitions();
  const bound = playEffect.bind(context);
  return (input: unknown) => bound.run(input, { signal: new AbortController().signal });
}

describe('BotEffectToolsFactory', () => {
  it('plays an effect the console knows', async () => {
    const result = await setup()({ effect: 'confetti' });

    expect(result.isError).toBe(false);
    expect(result.content).toContain('Played confetti');
  });

  it('refuses an effect the console cannot play', async () => {
    const result = await setup()({ effect: 'lasers' });

    expect(result.isError).toBe(true);
  });

  it('stops a turn past its effects', async () => {
    const call = setup();
    for (let played = 0; played < EFFECTS_PER_TURN; played += 1) {
      expect((await call({ effect: 'fireworks' })).isError).toBe(false);
    }
    const refused = await call({ effect: 'bombs' });

    expect(refused.isError).toBe(true);
    expect(refused.content).toContain(`already played ${EFFECTS_PER_TURN} effects`);
  });
});
