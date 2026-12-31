import { describe, expect, it, vi } from 'vitest';
import { artifactRepositoryFake } from '../../../../artifacts/__tests__/artifacts-ports.spec-support';
import { automationRunRepositoryFake } from '../../../../automations/__tests__/automations-ports.spec-support';
import { botRepositoryFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import type { BotLedgerReader } from '../../../../bots-chat/database/bot-ledger.repository.port';
import { BotAnalyticsResponseMapper } from '../../../dtos/bot-analytics-response.mapper';
import { FindBotAnalyticsQuery } from '../find-bot-analytics.query';
import { FindBotAnalyticsQueryHandler } from '../find-bot-analytics.query-handler';

const SCOPE = {
  organizationId: 'org-1',
  userId: 'user-1',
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

describe('FindBotAnalyticsQueryHandler', () => {
  it('answers the range, its days, and each bot by the name the workspace gives it', async () => {
    const toolTotals = vi.fn<BotLedgerReader['toolTotals']>(async () => [
      { botId: 'ada', tool: 'run_command', calls: 4, errors: 1 },
      { botId: 'deleted', tool: 'run_command', calls: 1, errors: 0 },
    ]);
    const ledger: BotLedgerReader = {
      usageByHour: async () => [],
      toolTotals,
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
    expect(answer.rows.map((row) => [row.botId, row.name, row.toolCalls])).toEqual([
      ['ada', 'Ada', 4],
      ['deleted', null, 1],
    ]);
    expect(toolTotals).toHaveBeenCalledWith({ organizationId: 'org-1', ...RANGE });
  });
});
