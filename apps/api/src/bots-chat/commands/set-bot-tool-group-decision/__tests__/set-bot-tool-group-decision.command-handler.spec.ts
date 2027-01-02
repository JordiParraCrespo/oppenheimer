import { emptyScope } from '@oppenheimer/backend-authz';
import { z } from 'zod';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import { botToolPermissionRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { botToolboxOver } from '../../../__tests__/bot-toolbox.spec-support';
import { defineBotTool } from '../../../application/tools/bot-tool.factory';
import type { BotToolPermissionRepositoryPort } from '../../../database/bot-tool-permission.repository.port';
import { SetBotToolGroupDecisionCommand } from '../set-bot-tool-group-decision.command';
import { SetBotToolGroupDecisionCommandHandler } from '../set-bot-tool-group-decision.command-handler';

/**
 * Setting a whole group at once. What breaks this: a tool of the group whose
 * old setting outlives the choice, a tool of another group written with it, or
 * a setting that is not the owner's. What each choice covers is the policy's spec.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();
const listed = (name: string, asks: boolean) =>
  defineBotTool({
    name,
    scope: 'pulls:write',
    asks,
    description: 'Acts on a pull request.',
    input: z.object({}),
    run: async () => 'Done.',
  });

function setup() {
  const replaceDecisions = vi.fn<BotToolPermissionRepositoryPort['replaceDecisions']>(
    async () => 'saved',
  );
  const handler = new SetBotToolGroupDecisionCommandHandler(
    botLookupFake({ bot: async () => bot }),
    botToolPermissionRepositoryFake({ replaceDecisions }),
    botToolboxOver(
      {
        group: 'github',
        definitions: () => [
          listed('comment_on_pull_request', true),
          listed('get_pull_request', false),
        ],
      },
      { group: 'mail', definitions: () => [listed('archive_mail', true)] },
    ),
  );
  const set = (decision: SetBotToolGroupDecisionCommand['decision']) =>
    handler.execute(
      new SetBotToolGroupDecisionCommand({ scope, botId: bot.id, group: 'github', decision }),
    );
  return { replaceDecisions, set };
}

describe('SetBotToolGroupDecisionCommandHandler', () => {
  it('replaces what every tool of the group was set to, as the owner’s', async () => {
    const { replaceDecisions, set } = setup();
    await set('ask');
    const [owned, tools, permissions] = replaceDecisions.mock.calls[0];
    expect(owned).toEqual({ organizationId: 'org-1', botId: 'bot-1' });
    expect(tools).toEqual(['comment_on_pull_request', 'get_pull_request']);
    expect(permissions.map((permission) => permission.getProps())).toEqual([
      expect.objectContaining({
        organizationId: 'org-1',
        botId: 'bot-1',
        tool: 'comment_on_pull_request',
        decision: 'ask',
        subject: null,
        createdByUserId: 'owner-1',
      }),
    ]);
  });

  it('only clears on default, so the group follows the preset again', async () => {
    const { replaceDecisions, set } = setup();
    await set('default');
    expect(replaceDecisions.mock.calls[0].slice(1)).toEqual([
      ['comment_on_pull_request', 'get_pull_request'],
      [],
    ]);
  });

  it('answers a bot deleted under it as BOTS_001', async () => {
    const { replaceDecisions, set } = setup();
    replaceDecisions.mockResolvedValueOnce('missing');
    await expect(set('off')).rejects.toMatchObject({ code: 'BOTS_001' });
  });
});
