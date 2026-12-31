import { Inject, Logger } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import { StopSessionCommand } from '../../../sessions/commands/stop-session/stop-session.command';
import { AutomationLimitsResolver } from '../../application/automation-limits.resolver';
import {
  runLimitSkippedLog,
  runLimitStopErroredLog,
  runLimitStopFailedLog,
} from '../../application/runs/automation-run-log.factory';
import { OwnerScopeResolver } from '../../application/runs/owner-scope.resolver';
import { AUTOMATION_REPOSITORY, AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import { isPastRunLimit } from '../../domain/runs/run-limit.policy';
import { EnforceRunLimitsCommand } from './enforce-run-limits.command';

/** No workspace may set a run limit below this; younger runs are not weighed. */
const SHORTEST_RUN_LIMIT_MS = 60_000;
const BATCH = 200;
/** How long past the platform's run ceiling a run the stop could not end is still retried. */
const ZOMBIE_GRACE = Duration.hours(1);

/**
 * The run limit (`maxRunSeconds`): a run still live past its
 * workspace's limit has its session **stopped** as the owner — the agent and
 * tmux end, the worktree stays, so the session can be restarted and the work
 * resumed. Stopping ends the live turn, so the run reads as cancelled and no
 * longer holds a place on its host. One that cannot be stopped does not hold
 * back the rest; its failure is thrown after them, and the next minute's sweep
 * finds it again.
 */
@CommandHandler(EnforceRunLimitsCommand)
export class EnforceRunLimitsCommandHandler
  implements ICommandHandler<EnforceRunLimitsCommand, number>
{
  private readonly logger = new Logger(EnforceRunLimitsCommandHandler.name);

  constructor(
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly limits: AutomationLimitsResolver,
    private readonly owners: OwnerScopeResolver,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(command: EnforceRunLimitsCommand): Promise<number> {
    const now = Time.fromDate(command.now);
    const candidates = await this.runs.findLiveDispatchedBefore(
      now.subtract(Duration.milliseconds(SHORTEST_RUN_LIMIT_MS)).toDate(),
      now.subtract(Duration.milliseconds(this.limits.maxRunCeilingMs).plus(ZOMBIE_GRACE)).toDate(),
      BATCH,
    );
    const limits = await this.limits.resolveMany([
      ...new Set(candidates.map((run) => run.organizationId)),
    ]);
    const over = candidates.filter((run) => {
      const limit = limits.get(run.organizationId);
      // Every candidate's workspace was asked for just above.
      return limit && isPastRunLimit(run.dispatchedAt, limit.maxRunSeconds, command.now);
    });
    const found = await this.automations.findManyByIdForSystem([
      ...new Set(over.map((run) => run.automationId)),
    ]);
    const ownerByAutomation = new Map(found.map(({ id, ownerUserId }) => [id, ownerUserId]));
    const scopeByOwner = new Map<string, AccessScope | null>();
    let stopped = 0;
    const failures: unknown[] = [];
    for (const run of over) {
      const ownerUserId = ownerByAutomation.get(run.automationId);
      if (!ownerUserId) {
        this.logger.warn(runLimitSkippedLog({ runId: run.runId, reason: 'automation_gone' }));
        continue;
      }
      try {
        const ownerKey = `${run.organizationId}:${ownerUserId}`;
        let scope = scopeByOwner.get(ownerKey);
        if (scope === undefined) {
          scope = await this.owners.resolve(run.organizationId, ownerUserId);
          scopeByOwner.set(ownerKey, scope);
        }
        if (!scope) {
          this.logger.warn(runLimitSkippedLog({ runId: run.runId, reason: 'owner_left' }));
          continue;
        }
        await this.commandBus.execute(new StopSessionCommand({ scope, sessionId: run.sessionId }));
        stopped += 1;
      } catch (error) {
        if (error instanceof AppError) {
          // Already closed, or no longer the owner's: nothing left to stop.
          this.logger.warn(runLimitStopFailedLog({ runId: run.runId, code: error.code }));
        } else {
          this.logger.error(runLimitStopErroredLog({ runId: run.runId, error }));
          failures.push(error);
        }
      }
    }
    if (failures.length > 0) throw failures[0];
    return stopped;
  }
}
