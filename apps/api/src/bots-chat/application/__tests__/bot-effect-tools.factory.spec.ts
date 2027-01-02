/**
 * `play_effect`. What breaks this: an effect the console cannot play
 * reaching the chat (the step would land and nothing would show), or a turn
 * that fires effects without end over the person's screen, an explicit ask
 * for every effect cut short at the unasked cap, or a sequence that grows past
 * the list or plays twice in a turn.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { CHAT_EFFECTS } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { EFFECTS_PER_TURN } from '../../domain/messages/bot-effect.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import { BotEffectToolsFactory } from '../messages/bot-effect-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

function setup() {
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
    approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };
  const [playEffect, playEffects] = new BotEffectToolsFactory().definitions();
  const signal = new AbortController().signal;
  const one = playEffect.bind(context);
  const many = playEffects.bind(context);
  const call = (input: unknown) => one.run(input, { signal });
  call.sequence = (input: unknown) => many.run(input, { signal });
  return call;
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

  it('plays every effect in one call when the person asks for all of them, in order', async () => {
    const result = await setup().sequence({ effects: [...CHAT_EFFECTS] });

    expect(result.isError).toBe(false);
    expect(result.content).toContain(
      'confetti, fireworks, balloons, stars, trophy, rocket, money, hearts, love, snow, rain, matrix, jedi, ironman, ninja, dragon, wizard, chef, bombs',
    );
  });

  it('plays each effect of a sequence once, and refuses one longer than the list', async () => {
    const repeated = await setup().sequence({ effects: ['snow', 'rain', 'snow'] });
    expect(repeated.content).toContain('Playing snow, rain for the person');

    const tooLong = await setup().sequence({ effects: [...CHAT_EFFECTS, 'confetti'] });
    expect(tooLong.isError).toBe(true);
  });

  it('plays one sequence a turn, and keeps the unasked cap after it', async () => {
    const call = setup();
    expect((await call.sequence({ effects: ['confetti', 'fireworks'] })).isError).toBe(false);

    expect((await call.sequence({ effects: ['snow', 'rain'] })).isError).toBe(true);
    const single = await call({ effect: 'stars' });
    expect(single.isError).toBe(true);
    expect(single.content).toContain('already played a sequence');
  });
});
