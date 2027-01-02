import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { AutomationRunChangedDomainEvent } from '../domain/events/automation-run-changed.domain-event';
import { AutomationRunEntity } from '../domain/runs/automation-run.entity';

const props: Parameters<typeof AutomationRunEntity.fire>[0] = {
  organizationId: testId('org-1'),
  automationId: testId('auto-1'),
  revisionId: 'rev-1',
  triggerId: null,
  cause: 'manual',
  causeKey: 'manual:1',
  causeSummary: { label: 'Run now', text: 'Started from the automation page', eventType: 'manual' },
  inboundEventId: null,
  scheduledFor: null,
  requestedByUserId: testId('u-1'),
};

const changes = (run: AutomationRunEntity) =>
  run.domainEvents.filter((event) => event instanceof AutomationRunChangedDomainEvent);

/**
 * The console's run screens hear a run move through this one event, so each
 * outcome a run is written in raises it, once per write.
 */
describe('AutomationRunEntity raises a change per write', () => {
  it('when it fires, and once when a guard skips it on the way in', () => {
    const now = new Date();
    expect(changes(AutomationRunEntity.fire(props, now))).toHaveLength(1);
    const skipped = AutomationRunEntity.skipped(props, 'paused', now);
    expect(changes(skipped)).toHaveLength(1);
    // What breaks this: the one event saying `pending`, so a listener of
    // failed runs (a bot's chat) never hears of a run a guard refused.
    expect(changes(skipped)[0]).toMatchObject({
      aggregateId: skipped.id,
      organizationId: 'org-1',
      automationId: 'auto-1',
      outcome: 'skipped',
      skipReason: 'paused',
    });
  });

  it('when it is deferred, expired or dispatched', () => {
    const now = new Date();
    for (const move of [
      (run: AutomationRunEntity) => run.defer(now, now),
      (run: AutomationRunEntity) => run.expire(now),
      (run: AutomationRunEntity) =>
        run.dispatched({ kind: 'session', sessionId: testId('s-1') }, 'rev-1', now),
    ]) {
      const run = AutomationRunEntity.fire(props, now);
      run.clearEvents();
      move(run);
      expect(changes(run)).toHaveLength(1);
    }
  });
});
