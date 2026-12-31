import type { BotId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { BOT_CHAIN_LIMITS, checkBotChain } from '../domain/turns/bot-chain.policy';

/**
 * `checkBotChain`'s whole decision table: the four
 * refusals at their edges, and the call that passes them all. The chain's
 * state is read under its lock by the repository (the integration spec);
 * here it is given.
 */
const asker = { botId: testId<BotId>('ada'), chainDepth: 0 };
const fresh = { bots: ['ada'], asks: 0 };

describe('checkBotChain', () => {
  it('lets a bot ask another bot the chain has not reached yet', () => {
    expect(checkBotChain(asker, testId('grace'), fresh)).toEqual({ allowed: true });
  });

  it('refuses a bot messaging itself, whatever else the chain allows', () => {
    const verdict = checkBotChain(asker, testId('ada'), { bots: [], asks: 0 });
    expect(verdict).toMatchObject({ allowed: false, refusal: expect.stringContaining('yourself') });
  });

  it('lets the last bot of a full-depth chain be reached, and refuses one more', () => {
    const atTwo = { botId: testId<BotId>('b'), chainDepth: BOT_CHAIN_LIMITS.maxDepth - 1 };
    expect(checkBotChain(atTwo, testId('c'), { bots: ['a', 'b'], asks: 2 })).toEqual({
      allowed: true,
    });
    const atThree = { botId: testId<BotId>('c'), chainDepth: BOT_CHAIN_LIMITS.maxDepth };
    expect(checkBotChain(atThree, testId('d'), { bots: ['a', 'b', 'c'], asks: 3 })).toMatchObject({
      allowed: false,
      refusal: expect.stringContaining(`${BOT_CHAIN_LIMITS.maxDepth} bots deep`),
    });
  });

  it('spends the budget to its last turn, then refuses', () => {
    const last = { bots: ['ada'], asks: BOT_CHAIN_LIMITS.turnBudget - 1 };
    expect(checkBotChain(asker, testId('grace'), last)).toEqual({ allowed: true });
    const spent = { bots: ['ada'], asks: BOT_CHAIN_LIMITS.turnBudget };
    expect(checkBotChain(asker, testId('grace'), spent)).toMatchObject({
      allowed: false,
      refusal: expect.stringContaining(`(${BOT_CHAIN_LIMITS.turnBudget})`),
    });
  });

  it('refuses a bot already in the chain, the one your message went to included', () => {
    const grace = { botId: testId<BotId>('grace'), chainDepth: 1 };
    const verdict = checkBotChain(grace, testId('ada'), { bots: ['ada', 'grace'], asks: 1 });
    expect(verdict).toMatchObject({ allowed: false, refusal: expect.stringContaining('circle') });
  });

  it('reads its limits as given, so a caller can hold a tighter chain', () => {
    const tight = { maxDepth: 1, turnBudget: 1 };
    expect(checkBotChain(asker, testId('grace'), fresh, tight)).toEqual({ allowed: true });
    expect(checkBotChain(asker, testId('grace'), { bots: ['ada'], asks: 1 }, tight).allowed).toBe(
      false,
    );
    expect(
      checkBotChain({ botId: testId('grace'), chainDepth: 1 }, testId('hopper'), fresh, tight)
        .allowed,
    ).toBe(false);
  });
});
