import { emptyScope } from '@oppenheimer/backend-authz';
import { z } from 'zod';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import { botToolPermissionRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { botToolboxOver } from '../../../__tests__/bot-toolbox.spec-support';
import { defineBotTool } from '../../../application/tools/bot-tool.factory';
import type { BotToolPermissionRepositoryPort } from '../../../database/bot-tool-permission.repository.port';
import { BotToolPermissionEntity } from '../../../domain/approvals/bot-tool-permission.entity';
import { SetBotToolGroupDecisionCommand } from '../set-bot-tool-group-decision.command';
import { SetBotToolGroupDecisionCommandHandler } from '../set-bot-tool-group-decision.command-handler';

/**
 * Setting a whole group at once. What breaks this: a tool of the group whose
 * old setting outlives the choice, a tool of another group written with it, or
 * a setting that is not the owner's. What each choice covers is the policy's spec.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();
const listed = (name: string, asks: boolean, perCallOnly = false) =>
  defineBotTool({
    name,
    scope: 'pulls:write',
    asks,
    perCallOnly,
    description: 'Acts on a pull request.',
    input: z.object({}),
    run: async () => 'Done.',
  });

function setup(held: BotToolPermissionEntity[] = []) {
  const written: ReturnType<BotToolPermissionEntity['getProps']>[] = [];
  const replaceDecisions = vi.fn<BotToolPermissionRepositoryPort['replaceDecisions']>(
    async (_bot, _tools, decide) => {
      written.push(...decide(held).map((permission) => permission.getProps()));
      return 'saved';
    },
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
          listed('merge_pull_request', true, true),
        ],
      },
      { group: 'mail', definitions: () => [listed('archive_mail', true)] },
      { group: 'sessions', definitions: () => [listed('sessions_start', true)] },
    ),
  );
  const set = (
    decision: SetBotToolGroupDecisionCommand['decision'],
    group: SetBotToolGroupDecisionCommand['group'] = 'github',
  ) =>
    handler.execute(new SetBotToolGroupDecisionCommand({ scope, botId: bot.id, group, decision }));
  return { replaceDecisions, written, set };
}

describe('SetBotToolGroupDecisionCommandHandler', () => {
  it('replaces what every tool of the group was set to, as the owner’s', async () => {
    const { replaceDecisions, written, set } = setup();
    await set('ask');
    const [owned, tools] = replaceDecisions.mock.calls[0];
    expect(owned).toEqual({ organizationId: 'org-1', botId: 'bot-1' });
    expect(tools).toEqual(['comment_on_pull_request', 'get_pull_request', 'merge_pull_request']);
    expect(written).toEqual([
      expect.objectContaining({
        organizationId: 'org-1',
        botId: 'bot-1',
        tool: 'comment_on_pull_request',
        decision: 'ask',
        subject: null,
        createdByUserId: 'owner-1',
      }),
      expect.objectContaining({ tool: 'merge_pull_request', decision: 'ask' }),
    ]);
  });

  it('keeps the owner’s Ask on a merge when the group goes to Allow', async () => {
    const own = BotToolPermissionEntity.decide({
      organizationId: bot.organizationId,
      botId: bot.id,
      tool: 'merge_pull_request',
      decision: 'ask',
      userId: scope.userId,
    });
    const { written, set } = setup([own]);
    await set('allow');
    expect(written.map(({ tool, decision }) => `${tool} ${decision}`)).toEqual([
      'comment_on_pull_request allow',
      'merge_pull_request ask',
    ]);
  });

  it('writes a start of a session once per place, and clears what an old name still set', async () => {
    const { replaceDecisions, written, set } = setup();
    await set('allow', 'sessions');
    const [, cleared] = replaceDecisions.mock.calls[0];
    const places = ['sessions_start:cloud', 'sessions_start:host'];
    expect(written.map(({ tool }) => tool)).toEqual(places);
    expect(cleared).toEqual(expect.arrayContaining([...places, 'sessions_start', 'start_session']));
    expect(cleared).not.toContain('send_mail');
  });

  it('only clears on default, so the group follows the preset again', async () => {
    const { replaceDecisions, written, set } = setup();
    await set('default');
    expect(replaceDecisions.mock.calls[0][1]).toEqual([
      'comment_on_pull_request',
      'get_pull_request',
      'merge_pull_request',
    ]);
    expect(written).toEqual([]);
  });

  it('answers a bot deleted under it as BOTS_001', async () => {
    const { replaceDecisions, set } = setup();
    replaceDecisions.mockResolvedValueOnce('missing');
    await expect(set('off')).rejects.toMatchObject({ code: 'BOTS_001' });
  });
});
