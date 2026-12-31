import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import { EnforceRunLimitsCommand } from '../commands/enforce-run-limits/enforce-run-limits.command';
import { FireDueSchedulesCommand } from '../commands/fire-due-schedules/fire-due-schedules.command';
import { RestageStalledRunsCommand } from '../commands/restage-stalled-runs/restage-stalled-runs.command';

const SCHEDULER_ID = 'automation-schedules-tick';

/**
 * The one-minute tick. One BullMQ job scheduler — one Redis entry, so it
 * ticks once whatever the number of replicas — that asks the database which
 * triggers are due. The schedules themselves live in
 * `automation_trigger.nextFireAt`, never in Redis.
 *
 * The same tick sweeps for runs still pending well past their time, whose
 * dispatch job ran out of retries or was lost with Redis, and re-stages them;
 * and stops the sessions of runs live past their workspace's run limit.
 */
@Processor(QUEUE_NAMES.AUTOMATION_SCHEDULES)
export class AutomationSchedulesProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly commandBus: CommandBus,
    @InjectQueue(QUEUE_NAMES.AUTOMATION_SCHEDULES)
    private readonly queue: Queue,
    private readonly clock: Clock,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(SCHEDULER_ID, { every: 60_000 }, { name: 'tick' });
  }

  async process(): Promise<{ fired: number; restaged: number; stopped: number }> {
    const now = this.clock.now().toDate();
    const fired = await this.commandBus.execute<FireDueSchedulesCommand, number>(
      new FireDueSchedulesCommand({ now }),
    );
    const restaged = await this.commandBus.execute<RestageStalledRunsCommand, number>(
      new RestageStalledRunsCommand({ now }),
    );
    const stopped = await this.commandBus.execute<EnforceRunLimitsCommand, number>(
      new EnforceRunLimitsCommand({ now }),
    );
    return { fired, restaged, stopped };
  }
}
