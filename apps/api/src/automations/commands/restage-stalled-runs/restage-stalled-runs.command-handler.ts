import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import { AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import { RestageStalledRunsCommand } from './restage-stalled-runs.command';

/** A run pending this long past its time has outlived its job's retries. */
const STALLED_AFTER = Duration.minutes(10);
const SWEEP_BATCH = 200;

/**
 * Re-stages the runs whose dispatch job ran out of retries or was lost with
 * Redis, and answers how many. What is left over the batch is the next minute's.
 */
@CommandHandler(RestageStalledRunsCommand)
export class RestageStalledRunsCommandHandler
  implements ICommandHandler<RestageStalledRunsCommand, number>
{
  constructor(
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
  ) {}

  async execute({ now }: RestageStalledRunsCommand): Promise<number> {
    return this.runs.restageStalled({
      staleBefore: Time.fromDate(now).subtract(STALLED_AFTER).toDate(),
      now,
      batch: SWEEP_BATCH,
    });
  }
}
