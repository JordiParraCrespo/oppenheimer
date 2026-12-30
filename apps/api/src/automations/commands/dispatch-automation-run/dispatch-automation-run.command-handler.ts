import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration } from '@oppenheimer/backend-core';
import { VersionConflictException } from '@oppenheimer/backend-ddd/domain';
import { runRefusedAtDispatchLog } from '../../application/runs/automation-run-log.factory';
import {
  type DispatchDecision,
  RunDispatchResolver,
} from '../../application/runs/run-dispatch.resolver';
import { AUTOMATION_REPOSITORY, AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import type { AutomationEntity } from '../../domain/automation.entity';
import type { AutomationRunEntity } from '../../domain/runs/automation-run.entity';
import { DispatchAutomationRunCommand } from './dispatch-automation-run.command';

/**
 * Dispatch: the guards decide, and a run that passes is launched by its
 * automation's target **as the owner**. The target's launch is idempotent on
 * the run's id, so a job the queue runs twice — or a crash between the launch
 * and the write below — finds what it launched instead of launching a second,
 * whatever became of the automation in between.
 */
@CommandHandler(DispatchAutomationRunCommand)
export class DispatchAutomationRunCommandHandler
  implements ICommandHandler<DispatchAutomationRunCommand, string>
{
  private readonly logger = new Logger(DispatchAutomationRunCommandHandler.name);

  constructor(
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly resolver: RunDispatchResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: DispatchAutomationRunCommand): Promise<string> {
    const foundRun = await this.runs.findOneForSystem(command.runId);
    if (foundRun.isNone() || !foundRun.unwrap().isPending) return 'settled';
    const run = foundRun.unwrap();
    const at = this.clock.now();
    // A deferred run's job can be claimed early by a retry; it waits its turn.
    if (run.availableAt > at.add(Duration.seconds(1)).toDate()) return 'not-yet';
    const foundAutomation = await this.automations.findOneByIdForSystem(run.automationId);
    if (foundAutomation.isNone()) return 'settled';
    const automation = foundAutomation.unwrap();
    const now = at.toDate();
    const { correlationId } = command.metadata;
    const decision = await this.resolver.decide(run, automation, now);
    switch (decision.kind) {
      case 'skip':
        run.skip(decision.reason, now);
        await this.runs.save(run, correlationId);
        if (decision.pause) await this.pause(automation, decision.pause, now);
        return decision.reason;
      case 'expire':
        run.expire(now);
        await this.runs.save(run, correlationId);
        return 'expired';
      case 'defer':
        run.defer(decision.until, now);
        await this.runs.save(run, correlationId);
        return 'deferred';
      case 'launched':
        run.dispatched(decision.ref, decision.revisionId, now);
        await this.runs.save(run, correlationId);
        return 'dispatched';
      case 'launch': // dated by when the target answers, which may take a while
        return this.launch(run, automation, decision, correlationId);
    }
  }

  private async launch(
    run: AutomationRunEntity,
    automation: AutomationEntity,
    { target, revisionId, launch, refusalOf }: Extract<DispatchDecision, { kind: 'launch' }>,
    correlationId: string,
  ): Promise<string> {
    try {
      run.dispatched(await launch(), revisionId, this.clock.now().toDate());
      await this.runs.save(run, correlationId);
      return 'dispatched';
    } catch (error) {
      const refusal = refusalOf(error);
      if (!refusal) throw error; // a fault, not a refusal: the queue retries it
      this.logger.warn(
        runRefusedAtDispatchLog({
          runId: run.id,
          target,
          code: (error as { code?: string }).code,
        }),
      );
      const refusedAt = this.clock.now().toDate();
      run.skip(refusal.reason, refusedAt);
      await this.runs.save(run, correlationId);
      // Refused as an earlier revision asked for it: the automation as it is
      // now has not been, and its next run finds out for itself.
      if (refusal.pause && revisionId === automation.revision.id) {
        await this.pause(automation, refusal.pause, refusedAt);
      }
      return refusal.reason;
    }
  }

  private async pause(
    automation: AutomationEntity,
    reason: Parameters<AutomationEntity['pause']>[0],
    now: Date,
  ): Promise<void> {
    if (automation.isDeleted || automation.isPaused) return;
    automation.pause(reason, now);
    await this.automations.saveForSystem(automation).catch((error: unknown) => {
      // Edited since it was read: what is stored now was not refused, and its next run finds out.
      if (!(error instanceof VersionConflictException)) throw error;
    });
  }
}
