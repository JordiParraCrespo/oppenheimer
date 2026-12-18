import { describe, expect, it } from 'vitest';
import { AutomationRunMapper } from '../automation-run.mapper';

const mapper = new AutomationRunMapper();
const base = { window: '30d', page: 1, limit: 10 } as const;

// The console's picked days are the reader's calendar days. What breaks it:
// midnight read in UTC, so a Madrid week starts an hour late, or the last day
// left out because the bound is its midnight rather than the next one.
describe('AutomationRunMapper.toRunFilters', () => {
  it("reads picked days from the first one's midnight to the one after the last, in the zone", () => {
    const filters = mapper.toRunFilters(
      { ...base, from: '2026-12-01', to: '2026-12-07', timeZone: 'Europe/Madrid' },
      new Date('2026-12-17T10:00:00Z'),
    );
    expect(filters.since.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(filters.until?.toISOString()).toBe('2026-12-07T23:00:00.000Z');
  });

  it('reads the window back from now, with no end, when no days are picked', () => {
    const filters = mapper.toRunFilters(
      { ...base, window: '7d' },
      new Date('2026-12-17T10:00:00Z'),
    );
    expect(filters.since.toISOString()).toBe('2026-12-10T10:00:00.000Z');
    expect(filters.until).toBeUndefined();
  });
});
