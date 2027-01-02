import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { EnforceRunLimitsCommand } from '../commands/enforce-run-limits/enforce-run-limits.command';
import { FireDueSchedulesCommand } from '../commands/fire-due-schedules/fire-due-schedules.command';
import { RestageStalledRunsCommand } from '../commands/restage-stalled-runs/restage-stalled-runs.command';
import { AutomationSchedulesProcessor } from '../infrastructure/automation-schedules.processor';

const NOW = new Date('2026-12-30T10:00:00Z');

describe('AutomationSchedulesProcessor', () => {
  // What breaks this: a step dropped from the tick, or one step's count told as another's.
  it('fires, re-stages, then stops, and answers what each did', async () => {
    const sent: unknown[] = [];
    const bus = commandBusFake(async (command) => {
      sent.push(command);
      return [3, 2, 1][sent.length - 1];
    });

    const done = await new AutomationSchedulesProcessor(
      bus,
      queueFake({}),
      new FakeClock(Time.fromDate(NOW)),
    ).process();

    expect(sent.map((command) => (command as object).constructor)).toEqual([
      FireDueSchedulesCommand,
      RestageStalledRunsCommand,
      EnforceRunLimitsCommand,
    ]);
    expect(done).toEqual({ fired: 3, restaged: 2, stopped: 1 });
  });
});
