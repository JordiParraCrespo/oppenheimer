import { type AccessScope, emptyScope } from '@oppenheimer/backend-authz';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { dataSourceFake } from '../../__tests__/nest-fakes.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { ormRepositoryFake } from '../../__tests__/store-fakes.spec-support';
import { AutomationResource } from '../automations.resource';
import { AutomationRunMapper } from '../database/automation-run.mapper';
import { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import { AutomationRunRepository, runTenantPredicate } from '../database/automation-run.repository';

function scope(overrides: Partial<AccessScope> = {}): AccessScope {
  return {
    ...emptyScope(testId('user-1'), testId('org-1')),
    ...overrides,
  };
}

describe('the runs list tenant predicate', () => {
  it('restates applyAccessScope for an organization-only resource — and the resource is one', () => {
    // runTenantPredicate is right only for this shape. If the resource gains a
    // team, own or grant dimension, go back to applyAccessScope.
    expect(AutomationResource.scopes).toEqual(['organization']);
    expect(AutomationResource.keys.organization).toBe('organizationId');
  });

  it("narrows to the caller's workspace, on the run itself", () => {
    expect(runTenantPredicate(scope(), 3)).toEqual({
      clause: 'run."organizationId" = $3',
      values: ['org-1'],
    });
  });

  it('keeps a bypass scope inside its active workspace', () => {
    expect(runTenantPredicate(scope({ bypass: true }), 2)).toEqual({
      clause: 'run."organizationId" = $2',
      values: ['org-1'],
    });
  });

  it('adds nothing for a bypass scope with no workspace', () => {
    expect(runTenantPredicate(scope({ bypass: true, organizationId: null }), 2)).toBeNull();
  });

  it('fails closed for a scope with no workspace', () => {
    expect(runTenantPredicate(scope({ organizationId: null }), 2)).toEqual({
      clause: 'FALSE',
      values: [],
    });
  });
});

describe('the runs page', () => {
  function repository(grouped: { status: string; count: string }[]) {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'run-1',
          status: 'completed',
          outcome: 'dispatched',
          cause: 'schedule',
          createdAt: '2026-09-01T10:00:00.000Z',
        },
      ])
      .mockResolvedValueOnce(grouped);
    const runs = new AutomationRunRepository(
      ormRepositoryFake(AutomationRunOrmEntity, {}),
      dataSourceFake({ query }),
      outboxServiceFake(),
      new AutomationRunMapper(),
    );
    return { runs, query };
  }

  const grouped = [
    { status: 'queued', count: '1' },
    { status: 'running', count: '2' },
    { status: 'completed', count: '5' },
    { status: 'failed', count: '3' },
    { status: 'cancelled', count: '4' },
    { status: 'skipped', count: '7' },
    { status: 'expired', count: '6' },
  ];
  const since = new Date('2026-08-28T10:00:00Z');

  it('reads the page and every count in two statements, bounded by the window and the tenant', async () => {
    const { runs, query } = repository(grouped);
    const page = await runs.page(scope(), { since }, 2, 10);
    expect(query).toHaveBeenCalledTimes(2);
    const [rowsSql, rowsValues] = query.mock.calls[0];
    expect(rowsSql).toContain('run."createdAt" >= $1 AND run."organizationId" = $2');
    expect(rowsSql).not.toContain(' IN (SELECT');
    // A bot routine's runs are its bot's, never the console's list.
    expect(rowsSql).toContain(`a."runTarget" = 'session'`);
    expect(rowsValues.slice(0, 2)).toEqual([since, 'org-1']);
    expect(rowsValues.slice(-2)).toEqual([10, 10]);
    const [countsSql, countsValues] = query.mock.calls[1];
    expect(countsSql).toContain('GROUP BY "status"');
    expect(countsValues).toEqual([since, 'org-1']);
    expect(page.items).toEqual([
      expect.objectContaining({ id: 'run-1', status: 'completed', cause: 'schedule' }),
    ]);
  });

  // What breaks this: the counts read only once the page has answered.
  it('reads the page and the counts together', async () => {
    const { runs, query } = repository(grouped);
    const reading = runs.page(scope(), { since }, 1, 10);
    expect(query).toHaveBeenCalledTimes(2);
    await reading;
  });

  it('totals the requested statuses and counts the listed ones, from one grouping', async () => {
    const { runs } = repository(grouped);
    const listed = await runs.page(scope(), { since }, 1, 10);
    expect(listed.total).toBe(1 + 2 + 5 + 3 + 4);
    expect(listed.counts).toEqual({ all: 15, completed: 5, failed: 3, running: 3 });

    const skipped = await repository(grouped).runs.page(
      scope(),
      { since, statuses: ['skipped', 'skipped'] },
      1,
      10,
    );
    expect(skipped.total).toBe(7);
    expect(skipped.counts.all).toBe(15);
  });
});
