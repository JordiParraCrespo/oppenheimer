import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { describe, expect, it } from 'vitest';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { BotEntity } from '../../../../bots/domain/bot.entity';
import { slackSealerFake } from '../../../__tests__/slack-ports.spec-support';
import { SlackAccountResponseMapper } from '../../../dtos/slack-account-response.mapper';
import { FindSlackAppSetupQuery } from '../find-slack-app-setup.query';
import { FindSlackAppSetupQueryHandler } from '../find-slack-app-setup.query-handler';

/**
 * The address a bot's Slack app posts its events to. What breaks if this
 * regresses: an app created with an address Slack cannot reach, or one offered
 * by a server that cannot keep its token.
 */
const scope: AccessScope = {
  userId: randomUUID(),
  organizationId: randomUUID(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const bot = BotEntity.createNew({
  organizationId: randomUUID(),
  createdByUserId: scope.userId,
  name: 'Juno',
  description: '',
  avatarColor: 'mint',
  groupId: null,
  homeHostId: null,
  provider: 'anthropic',
});

function setup({
  eventsBaseUrl,
  configured = true,
}: {
  eventsBaseUrl?: string;
  configured?: boolean;
}) {
  const handler = new FindSlackAppSetupQueryHandler(
    queryBusFake(async () => bot),
    new ConfigService({
      slack: { eventsBaseUrl },
      app: { betterAuthUrl: 'https://api.example.test' },
    }),
    slackSealerFake({ isConfigured: () => configured }),
    new SlackAccountResponseMapper(),
  );
  return handler.execute(new FindSlackAppSetupQuery({ scope, botId: bot.id }));
}

describe('FindSlackAppSetupQueryHandler', () => {
  it('sends the events to the address set for Slack, else to this API’s own', async () => {
    const path = `/api/v1/slack/events?bot=${bot.id}`;
    await expect(setup({ eventsBaseUrl: 'https://hooks.example.test' })).resolves.toMatchObject({
      eventsUrl: `https://hooks.example.test${path}`,
    });
    await expect(setup({})).resolves.toMatchObject({
      eventsUrl: `https://api.example.test${path}`,
    });
  });

  it('answers SLACK_003 on a server that keeps no Slack tokens', async () => {
    await expect(setup({ configured: false })).rejects.toMatchObject({ code: 'SLACK_003' });
  });
});
