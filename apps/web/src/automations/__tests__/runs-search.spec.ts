import { describe, expect, it } from 'vitest';
import { runLocation } from '../lib/run-location';
import { runsSearchSchema } from '../tables/runs-table/lib/runs-search';

/**
 * The runs list lives in the URL, so a filtered list is a link someone can
 * send. A value the schema does not accept reads as absent (the default), never
 * as an error that fails the route.
 */
describe('runsSearchSchema', () => {
  it('keeps every facet and the page', () => {
    expect(
      runsSearchSchema.parse({
        status: 'failed',
        automation: 'a1',
        project: 'p1',
        range: 'yesterday',
        page: '3',
      }),
    ).toEqual({
      status: 'failed',
      automation: 'a1',
      project: 'p1',
      range: 'yesterday',
      from: undefined,
      to: undefined,
      page: 3,
    });
  });

  // A link sent before the list took days still opens on its period.
  it('reads an old window as the period that replaced it', () => {
    expect(runsSearchSchema.parse({ window: '7d' }).range).toBe('d7');
    expect(runsSearchSchema.parse({ window: '24h' }).range).toBe('today');
  });

  // A name every object inherits is no window: it must read as the default,
  // not as a period the list cannot count, which crashed the route.
  it('reads an inherited name as no window', () => {
    expect(runsSearchSchema.parse({ window: 'constructor' }).range).toBeUndefined();
    expect(runsSearchSchema.parse({ window: '__proto__' }).range).toBeUndefined();
  });

  // The API refuses more than 90 days or a backwards period: a hand-edited
  // link is put in order and keeps its last days rather than failing the list.
  it('keeps picked days in order, at most 90', () => {
    expect(runsSearchSchema.parse({ from: '2026-12-09', to: '2026-12-01' })).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-09',
    });
    expect(runsSearchSchema.parse({ from: '2026-01-01', to: '2026-12-31' })).toMatchObject({
      from: '2026-10-03',
      to: '2026-12-31',
    });
    expect(runsSearchSchema.parse({ from: '2026-12-01' })).toMatchObject({
      from: undefined,
      to: undefined,
    });
  });

  it('reads a value it does not accept as absent', () => {
    expect(
      runsSearchSchema.parse({ status: 'exploded', range: '1y', page: '0', automation: '' }),
    ).toEqual({
      status: undefined,
      automation: undefined,
      project: undefined,
      range: undefined,
      from: undefined,
      to: undefined,
      page: undefined,
    });
  });
});

describe('runLocation', () => {
  it("opens a started run's session beside the automations list", () => {
    expect(runLocation({ automationId: 'a1', sessionId: 's1' })).toEqual({
      to: '/automations/$automationId/sessions/$sessionId',
      params: { automationId: 'a1', sessionId: 's1' },
    });
  });

  it('opens the Runs tab for a run that has no session yet', () => {
    expect(runLocation({ automationId: 'a1', sessionId: null })).toEqual({
      to: '/automations/runs',
    });
  });
});
