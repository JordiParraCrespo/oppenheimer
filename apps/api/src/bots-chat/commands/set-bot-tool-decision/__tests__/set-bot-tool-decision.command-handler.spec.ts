import { emptyScope } from '@oppenheimer/backend-authz';
import { z } from 'zod';
import { testId } from '../../../../__tests__/ids.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import type { BotLookupPort } from '../../../../bots/application/bot-lookup.port';
import { botToolPermissionRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { botToolboxOver } from '../../../__tests__/bot-toolbox.spec-support';
import { defineBotTool } from '../../../application/tools/bot-tool.factory';
import type { BotToolPermissionRepositoryPort } from '../../../database/bot-tool-permission.repository.port';
import { SetBotToolDecisionCommand } from '../set-bot-tool-decision.command';
import { SetBotToolDecisionCommandHandler } from '../set-bot-tool-decision.command-handler';

/**
 * Setting one tool's Allow, Ask or Off. What breaks this:
 * a setting stored for a tool the catalog does not have; merging made
 * standing through Settings; `default` stored as a row rather than clearing
 * one. The upsert itself is the integration suite's.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();
const listed = (name: string, perCallOnly = false) =>
  defineBotTool({
    name,
    scope: 'pulls:write',
    asks: true,
    perCallOnly,
    description: 'Acts on a pull request.',
    input: z.object({}),
    run: async () => 'Done.',
  });

function setup() {
  const settings = {
    setDecision: vi.fn<BotToolPermissionRepositoryPort['setDecision']>(async () => 'saved'),
    clearDecision: vi.fn<BotToolPermissionRepositoryPort['clearDecision']>(async () => {}),
  };
  const toolbox = botToolboxOver({
    group: 'github',
    definitions: () => [listed('comment_on_pull_request'), listed('merge_pull_request', true)],
  });
  const handler = new SetBotToolDecisionCommandHandler(
    { bot: async () => bot } satisfies BotLookupPort,
    botToolPermissionRepositoryFake(settings),
    toolbox,
  );
  const set = (tool: string, decision: SetBotToolDecisionCommand['decision']) =>
    handler.execute(new SetBotToolDecisionCommand({ scope, botId: bot.id, tool, decision }));
  return { settings, set };
}

describe('SetBotToolDecisionCommandHandler', () => {
  it('stores the owner’s decision for the tool, as theirs', async () => {
    const { settings, set } = setup();
    await set('comment_on_pull_request', 'off');
    const stored = settings.setDecision.mock.calls[0][0];
    expect(stored.getProps()).toMatchObject({
      organizationId: 'org-1',
      botId: 'bot-1',
      tool: 'comment_on_pull_request',
      decision: 'off',
      subject: null,
      createdByUserId: 'owner-1',
    });
  });

  it('clears the setting on default, so the tool follows the preset again', async () => {
    const { settings, set } = setup();
    await set('comment_on_pull_request', 'default');
    expect(settings.clearDecision).toHaveBeenCalledWith(
      'org-1',
      'bot-1',
      'comment_on_pull_request',
    );
    expect(settings.setDecision).not.toHaveBeenCalled();
  });

  it('refuses a tool the catalog does not have with BOTS_029, storing nothing', async () => {
    const { settings, set } = setup();
    await expect(set('rm_rf', 'allow')).rejects.toMatchObject({ code: 'BOTS_029' });
    expect(settings.setDecision).not.toHaveBeenCalled();
  });

  it('refuses Allow for a tool decided call by call with BOTS_030, but takes Off', async () => {
    const { settings, set } = setup();
    await expect(set('merge_pull_request', 'allow')).rejects.toMatchObject({ code: 'BOTS_030' });
    expect(settings.setDecision).not.toHaveBeenCalled();
    await set('merge_pull_request', 'off');
    expect(settings.setDecision).toHaveBeenCalledTimes(1);
  });

  it('answers a bot deleted under it as BOTS_001', async () => {
    const { settings, set } = setup();
    settings.setDecision.mockResolvedValueOnce('missing');
    await expect(set('comment_on_pull_request', 'ask')).rejects.toMatchObject({ code: 'BOTS_001' });
  });
});
