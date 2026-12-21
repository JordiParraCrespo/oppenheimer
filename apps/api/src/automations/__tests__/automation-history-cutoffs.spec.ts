import type { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Some } from 'oxide.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboundEventLookupPort } from '../../inbound-events/application/inbound-event-lookup.port';
import { AutomationListingResolver } from '../application/automation-listing.resolver';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationWebhookRepositoryPort } from '../database/automation-webhook.repository.port';
import type { AutomationEntity } from '../domain/automation.entity';
import { AutomationRetentionProcessor } from '../infrastructure/automation-retention.processor';
import { FindAutomationQuery } from '../queries/find-automation/find-automation.query';
import { FindAutomationQueryHandler } from '../queries/find-automation/find-automation.query-handler';
import { PreviewTriggerQuery } from '../queries/preview-trigger/preview-trigger.query';
import { PreviewTriggerQueryHandler } from '../queries/preview-trigger/preview-trigger.query-handler';

/**
 * How far back the retention purge, the run-history digests and the trigger
 * preview reach: the configured number of days, each 24 elapsed hours, read
 * from one sample of the clock per operation. The clock is frozen at noon on
 * the day Madrid moved to summer time, and every window crosses that one
 * change, so a cutoff counted in calendar days in the local zone would land an
 * hour off (13:00Z instead of 12:00Z). What breaks
 * this: a cutoff counted in calendar days, a days setting read wrong, or a
 * purge that samples the clock per batch and moves its cutoff mid-run.
 */
const NOW = '2026-03-29T12:00:00.000Z';
const scope = emptyScope('owner-1', 'org-1');

beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Madrid');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function digestRuns(): AutomationRunRepositoryPort {
  const digests = vi.fn<AutomationRunRepositoryPort['digests']>(async () => new Map());
  return { digests } as Pick<AutomationRunRepositoryPort, 'digests'> as AutomationRunRepositoryPort;
}

describe('the automation retention purge', () => {
  function processor(automationRunDays: number, deleteBefore: (cutoff: Date) => number) {
    const runs = {
      deleteBefore: vi.fn(async (cutoff: Date) => deleteBefore(cutoff)),
    } as unknown as AutomationRunRepositoryPort;
    const config = {
      getOrThrow: () => ({ automationRunDays, batchSize: 2, maxBatches: 5 }),
    } as unknown as ConfigService;
    return { runs, purge: new AutomationRetentionProcessor(runs, {} as never, config) };
  }

  it('deletes runs older than the configured days, counted in elapsed hours across DST', async () => {
    const { runs, purge } = processor(60, () => 0);
    await purge.process();
    expect(vi.mocked(runs.deleteBefore).mock.calls[0]?.[0].toISOString()).toBe(
      '2026-01-28T12:00:00.000Z',
    );
  });

  it('keeps one cutoff for every batch while the clock moves between them', async () => {
    let batch = 0;
    const { runs, purge } = processor(45, () => {
      vi.setSystemTime(Date.now() + 3_600_000);
      batch += 1;
      return batch < 3 ? 2 : 1;
    });
    expect(await purge.process()).toBe(5);
    const cutoffs = vi.mocked(runs.deleteBefore).mock.calls.map(([cutoff]) => cutoff.toISOString());
    expect(cutoffs).toEqual([
      '2026-02-12T12:00:00.000Z',
      '2026-02-12T12:00:00.000Z',
      '2026-02-12T12:00:00.000Z',
    ]);
  });
});

describe('the run-history window', () => {
  it("reads an automation's digest from exactly thirty elapsed days back", async () => {
    const runs = digestRuns();
    const automations = {
      findOneById: vi.fn(async () =>
        Some({ id: 'auto-1', target: { kind: 'session' } } as unknown as AutomationEntity),
      ),
    } as unknown as AutomationRepositoryPort;
    await new FindAutomationQueryHandler(automations, runs).execute(
      new FindAutomationQuery({ scope, automationId: 'auto-1' }),
    );
    expect(vi.mocked(runs.digests).mock.calls[0]?.[2].toISOString()).toBe(
      '2026-02-27T12:00:00.000Z',
    );
  });

  it("reads a list's digests from the same thirty elapsed days", async () => {
    const runs = digestRuns();
    const automations = {
      page: vi.fn(async () => ({ items: [{ id: 'auto-1' }], total: 1, counts: {} })),
      facets: vi.fn(async () => ({})),
    } as unknown as AutomationRepositoryPort;
    const resolver = new AutomationListingResolver(
      automations,
      runs,
      {} as AutomationWebhookRepositoryPort,
    );
    await resolver.page(scope, {} as never, { page: 1, limit: 20 });
    expect(vi.mocked(runs.digests).mock.calls[0]?.[2].toISOString()).toBe(
      '2026-02-27T12:00:00.000Z',
    );
  });
});

describe('the trigger preview window', () => {
  async function previewSince(days: number): Promise<string | undefined> {
    const findMatching = vi.fn<InboundEventLookupPort['findMatching']>(async () => ({
      count: 0,
      sample: [],
    }));
    const result = await new PreviewTriggerQueryHandler({ findMatching }).execute(
      new PreviewTriggerQuery({
        scope,
        input: {
          source: 'github',
          event: 'pr_opened',
          repositories: [42],
          filter: { op: 'any' },
          days,
        },
      }),
    );
    expect(result.days).toBe(days);
    return findMatching.mock.calls[0]?.[0].since.toISOString();
  }

  it('looks back the asked days, each 24 elapsed hours, across a DST change', async () => {
    expect(await previewSince(7)).toBe('2026-03-22T12:00:00.000Z');
    expect(await previewSince(1)).toBe('2026-03-28T12:00:00.000Z');
    expect(await previewSince(30)).toBe('2026-02-27T12:00:00.000Z');
  });
});
