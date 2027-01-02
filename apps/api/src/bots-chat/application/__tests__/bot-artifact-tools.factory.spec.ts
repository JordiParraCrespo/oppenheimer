/**
 * What `publish_artifact` tells the bot: published, revised, or revised with its
 * public link closed. What breaks this: a bot that goes on sending a link that
 * no longer opens. Publishing itself is the artifacts module's spec.
 */
import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { flagEvaluatorFake } from '../../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import { BotArtifactToolsFactory } from '../messages/bot-artifact-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

const artifactId = '0d9f6a4e-0000-4000-8000-000000000001';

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
  budget: new BotTurnBudget(),
  clock: CALL_CLOCK,
  credentialScopes: null,
  approvals: { request: vi.fn() },
};

describe('publish_artifact', () => {
  it.each([
    [{ revised: false, unshared: false }, 'core/tools-artifacts.published'],
    [{ revised: true, unshared: false }, 'core/tools-artifacts.revised'],
    [{ revised: true, unshared: true }, 'core/tools-artifacts.revised-unshared'],
  ] as const)('answers %j with its own words', async (published, prompt) => {
    const [publish] = new BotArtifactToolsFactory(
      commandBusFake(vi.fn(async () => ({ artifactId, ...published }))),
      queryBusFake(vi.fn()),
      new ConfigService({}),
      flagEvaluatorFake({ isEnabled: () => true }),
    ).definitions();

    const { content } = await publish
      .bind(context)
      .run(
        { title: 'Report', format: 'markdown', content: '# Report' },
        { signal: new AbortController().signal },
      );

    expect(content).toBe(promptText(prompt, { title: 'Report', artifactId }));
  });
});
