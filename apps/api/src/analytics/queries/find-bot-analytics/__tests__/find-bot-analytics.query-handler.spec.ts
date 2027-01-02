import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { artifactRepositoryFake } from '../../../../artifacts/__tests__/artifacts-ports.spec-support';
import { automationRunRepositoryFake } from '../../../../automations/__tests__/automations-ports.spec-support';
import { botRepositoryFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import type {
  BotLedgerReader,
  BotUsageHour,
} from '../../../../bots-chat/database/bot-ledger.repository.port';
import { BotAnalyticsResponseMapper } from '../../../dtos/bot-analytics-response.mapper';
import { FindBotAnalyticsQuery } from '../find-bot-analytics.query';
import { FindBotAnalyticsQueryHandler } from '../find-bot-analytics.query-handler';

const SCOPE = {
  organizationId: testId<OrganizationId>('org-1'),
  userId: testId<UserId>('user-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const RANGE = { from: '2026-12-05', to: '2026-12-06', timeZone: 'Europe/Madrid' };
const NO_CARDS = {
  asked: 0,
  approved: 0,
  decided: 0,
  medianDecideMs: null,
  p75DecideMs: null,
};

const turnsOf = (botId: BotId, turns: number): BotUsageHour => ({
  botId,
  hourStart: Date.parse('2026-12-05T09:00:00Z'),
  day: '2026-12-05',
  origin: 'message',
  status: 'completed',
  failure: null,
  provider: 'anthropic',
  model: 'claude-sonnet-4',
  turns,
  messages: turns,
  activeMs: 1000,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

describe('FindBotAnalyticsQueryHandler', () => {
  it('answers the range, its days, and each bot by the name the workspace gives it', async () => {
    const usageByHour = vi.fn<BotLedgerReader['usageByHour']>(async () => [
      turnsOf(testId('ada'), 2),
      turnsOf(testId('deleted'), 1),
    ]);
    const ledger: BotLedgerReader = {
      usageByHour,
      toolTotals: async () => [],
      toolsByDay: async () => [],
      turnTimes: async () => [],
      decisions: async () => [],
      decisionTimes: async () => ({ range: NO_CARDS, byTool: [] }),
      goalEnds: async () => [],
    };
    const handler = new FindBotAnalyticsQueryHandler(
      ledger,
      botRepositoryFake({ namesById: async () => new Map([['ada', 'Ada']]) }),
      automationRunRepositoryFake({ countsByDay: async () => [] }),
      artifactRepositoryFake({ countMade: async () => 3 }),
      { allowable: () => new Set<string>() },
      new BotAnalyticsResponseMapper(),
    );

    const answer = await handler.execute(new FindBotAnalyticsQuery({ scope: SCOPE, range: RANGE }));

    expect(answer).toMatchObject({
      ...RANGE,
      days: ['2026-12-05', '2026-12-06'],
      bots: 1,
      totals: { artifactsKept: 3 },
    });
    expect(answer.rows.map((row) => [row.botId, row.name, row.turns])).toEqual([
      ['ada', 'Ada', 2],
      ['deleted', null, 1],
    ]);
    expect(usageByHour).toHaveBeenCalledWith({ organizationId: 'org-1', ...RANGE });
  });
});
