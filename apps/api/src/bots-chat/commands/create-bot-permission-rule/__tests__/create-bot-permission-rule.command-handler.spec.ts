import { emptyScope } from '@oppenheimer/backend-authz';
import { BOT_PERMISSION_RULES_MAX } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import { botPermissionRuleRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import type { BotPermissionRuleRepositoryPort } from '../../../database/bot-permission-rule.repository.port';
import { CreateBotPermissionRuleCommand } from '../create-bot-permission-rule.command';
import { CreateBotPermissionRuleCommandHandler } from '../create-bot-permission-rule.command-handler';

/**
 * Writing a rule for a bot. What breaks this: a rule stored on another bot or
 * past the cap, or one the write refused answered as written, so the owner
 * believes a call will ask when it will not.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();

function setup(outcome: Awaited<ReturnType<BotPermissionRuleRepositoryPort['insert']>>) {
  const lookup = botLookupFake({ bot: async () => bot });
  const rules = botPermissionRuleRepositoryFake({ insert: async () => outcome });
  const handler = new CreateBotPermissionRuleCommandHandler(lookup, rules);
  const run = () =>
    handler.execute(
      new CreateBotPermissionRuleCommand({
        scope,
        botId: bot.id,
        effect: 'ask',
        text: 'Ask before merging anything.',
      }),
    );
  return { lookup, rules, run };
}

describe('CreateBotPermissionRuleCommandHandler', () => {
  it('stores the rule on the caller’s bot, by the caller, under the cap', async () => {
    const { lookup, rules, run } = setup('inserted');

    const id = await run();

    expect(lookup.bot).toHaveBeenCalledWith(scope, bot.id);
    const [rule, max] = rules.insert.mock.calls[0];
    expect(rule).toMatchObject({
      id,
      organizationId: bot.organizationId,
      botId: bot.id,
      effect: 'ask',
      text: 'Ask before merging anything.',
      createdByUserId: 'owner-1',
    });
    expect(max).toBe(BOT_PERMISSION_RULES_MAX);
  });

  it('refuses a rule past the cap with BOTS_031, and one for a bot deleted meanwhile with BOTS_001', async () => {
    await expect(setup('full').run()).rejects.toMatchObject({ code: 'BOTS_031' });
    await expect(setup('missing').run()).rejects.toMatchObject({ code: 'BOTS_001' });
  });
});
