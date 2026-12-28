import type { AccessScope } from '@oppenheimer/backend-authz';
import type { AutomationPausedReason, AutomationSkipReason } from '@oppenheimer/shared/automations';
import type { AutomationEntity } from '../../domain/automation.entity';
import type { AutomationRunTargetKind, RunDispatchRef } from '../../domain/automation.types';
import type { AutomationLimits } from '../../domain/automation-limits.policy';
import type { AutomationRunEntity } from '../../domain/runs/automation-run.entity';
import type { RunEventView } from '../../domain/runs/run-launch.policy';
import type { RunRefusal } from '../../domain/runs/run-refusal.policy';

/** What a target is handed once the shared guards (deleted, paused, stale, the owner) have passed. */
export interface RunTargetContext {
  run: AutomationRunEntity;
  automation: AutomationEntity;
  /** The owner's access in the workspace, resolved at dispatch. */
  scope: AccessScope;
  limits: AutomationLimits;
  /** The event that fired it, for an event trigger; null for a schedule or Run now. */
  event: RunEventView | null;
  now: Date;
}

export type RunTargetDecision<TInput> =
  | { kind: 'skip'; reason: AutomationSkipReason; pause: AutomationPausedReason | null }
  | { kind: 'defer'; until: Date }
  | {
      kind: 'launch';
      input: TInput;
      /** The revision `input` was read off, which the run records. */
      revisionId: string;
    };

/** What an earlier attempt at a run launched, and the revision it launched. */
export interface EarlierLaunch {
  ref: RunDispatchRef;
  revisionId: string;
}

/** What `recover` found: the launch, too early to say, or nothing (null), so the run can be settled. */
export type RunRecovery =
  | ({ kind: 'launched' } & EarlierLaunch)
  | { kind: 'defer'; until: Date }
  | null;

/**
 * How a run of one kind of automation is carried out. The dispatcher runs the
 * guards every run shares and then hands the run to the target its automation
 * names: the target runs its own guards, says
 * what it will launch, and launches it as the owner. A target is contributed
 * by the module that owns what it starts (`AutomationsModule.contributeRunTargets`),
 * so the dispatcher names no other module.
 */
export interface AutomationRunTargetPort<TInput = unknown> {
  readonly kind: AutomationRunTargetKind;
  /**
   * What an earlier attempt at this run launched and the run never recorded
   * (its acknowledgement was lost), or null. Asked before any guard, because
   * a guard decides what may start and this already did. A target without it
   * has nothing to find.
   */
  findLaunched?(run: AutomationRunEntity): Promise<EarlierLaunch | null>;
  /**
   * For a run whose automation was since paused or deleted: finds and records
   * what an earlier attempt started but no record here shows, which would
   * belong to nobody once the run is settled. It never starts anything.
   */
  recover?(context: RunTargetContext): Promise<RunRecovery>;
  /** Its own guards, then what to launch; reads the world but changes nothing but a slot claim. */
  decide(context: RunTargetContext): Promise<RunTargetDecision<TInput>>;
  /** Carry the run out; idempotent on the run's id, since a queue job can run twice. */
  launch(context: RunTargetContext, input: TInput): Promise<RunDispatchRef>;
  /** What a refusal thrown by `launch` means for the run; null for a fault the queue retries. */
  refusalOf(error: unknown): RunRefusal | null;
}
