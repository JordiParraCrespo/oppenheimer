import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, type ICommand } from '@nestjs/cqrs';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import { hostHeldBy, isVendorPlace } from '@oppenheimer/shared/automations';
import type { HostVitalsPort } from '../../hosts/application/presence/host-vitals.port';
import { HOST_VITALS } from '../../hosts/hosts.di-tokens';
import type { StartCloudSessionCommand } from '../../sessions/commands/start-cloud-session/start-cloud-session.command';
import type { SessionCommandResult } from '../../sessions/domain/session-command.types';
import { SessionErrors } from '../../sessions/domain/sessions.errors';
import type {
  AutomationRunTargetPort,
  EarlierLaunch,
  RunRecovery,
  RunTargetContext,
  RunTargetDecision,
} from '../application/runs/automation-run-target.port';
import {
  toLaunchCommand,
  toRecoveryCommand,
  toSessionLaunch,
} from '../application/runs/run-session-launch.factory';
import { sessionTargetOf } from '../application/session-target.policy';
import { AUTOMATION_REPOSITORY, AUTOMATION_RUN_REPOSITORY } from '../automations.di-tokens';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationEntity } from '../domain/automation.entity';
import type { RunDispatchRef, RunSessionLaunch } from '../domain/automation.types';
import type { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import {
  capacityGuard,
  diskGuard,
  firstRefusal,
  overlapGuard,
} from '../domain/runs/fire-guard.policy';
import { composeRunPrompt, runCheckout, runSessionKey } from '../domain/runs/run-launch.policy';
import { type RunRefusal, runRefusalOf } from '../domain/runs/run-refusal.policy';

/**
 * How long a run waits after losing the race for a slot. Short, because what it
 * lost to is another run starting right now rather than a busy host: the next
 * attempt reads a settled count.
 */
const CLAIM_LOST_DELAY_MS = 5_000;

/**
 * How long a reservation counts for. Long enough that a slow launch is not
 * double-booked, short enough that a process dying between the claim and the
 * session frees the slot without anything having to clean up.
 */
const CLAIM_TTL = Duration.minutes(2);

/** The run's key already names a session that is not the run's own, so it can start none. */
class RunKeyTakenError extends Error {
  constructor(runId: string) {
    super(`The session under run ${runId}'s key is not the run's own`);
  }
}

/**
 * A run that starts a session where the automation runs: on its host,
 * in Claude Code's cloud from that host, or at a vendor with no host
 * (`AUTOMATION_PLACES`). It is created **as the owner** through the same
 * command a person's session goes through: the guards that only a
 * session needs — overlap, the host's capacity and disk, the slot claim —
 * and then the session itself. A session in the cloud holds no place on a
 * host, so only overlap holds it back. The session's idempotency key is the
 * run's id, so a job the queue runs twice — or a crash between the create
 * and the run's write — finds the session already made instead of making a
 * second.
 *
 * A vendor's agent may be running though its answer never came, so a run that
 * already asked a vendor is launched again as it was then: an automation
 * edited or moved to a host in between changes the next run, not this one.
 * One paused or deleted in between starts nothing more: its run only looks
 * for the agent it may already have (`recover`).
 */
@Injectable()
export class SessionRunTarget implements AutomationRunTargetPort<RunSessionLaunch> {
  readonly kind = 'session' as const;

  constructor(
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(HOST_VITALS)
    private readonly vitals: HostVitalsPort,
    private readonly commandBus: CommandBus,
  ) {}

  async findLaunched(run: AutomationRunEntity): Promise<EarlierLaunch | null> {
    const found = await this.runs.findStartedSessionForSystem(run.id, runSessionKey(run.id));
    if (found.isNone()) return null;
    const { sessionId, revisionId } = found.unwrap();
    return { ref: { kind: 'session', sessionId }, revisionId };
  }

  /**
   * A vendor is asked before its session is written, so its agent can be
   * running with no session to find. A host's session is written first, so
   * `findLaunched` is the whole answer there. The slot claim says only that
   * the vendor was about to be asked; whether it was, the vendor says.
   */
  async recover(context: RunTargetContext): Promise<RunRecovery> {
    const asked = await this.askedOfVendor(context.run);
    const launch = asked && this.sessionOf(asked, context.event);
    if (launch?.kind !== 'launch') return null;
    const command = toRecoveryCommand(launch.input, this.commandProps(context));
    if (!command) return null;
    try {
      const ref = await this.ownSession(context.run, command);
      return { kind: 'launched', ref, revisionId: launch.revisionId };
    } catch (error) {
      if (error instanceof AppError && error.code === SessionErrors.NOT_FOUND.code) {
        return this.untilAnswered(context);
      }
      if (this.refusalOf(error)) return null;
      throw error;
    }
  }

  async decide(context: RunTargetContext): Promise<RunTargetDecision<RunSessionLaunch>> {
    const { run, limits, now } = context;
    const automation = await this.toLaunch(context);
    // The host whose slots and disk the session takes; none in the cloud.
    const hostId = hostHeldBy(sessionTargetOf(automation).revision);
    // A run live past the run limit is being stopped; it holds no place.
    const liveSince = Time.fromDate(now).subtract(Duration.seconds(limits.maxRunSeconds)).toDate();
    const [otherLive, liveOnHost, freeDisk] = await Promise.all([
      this.runs.countLiveForAutomation(automation.id, run.id, liveSince),
      hostId ? this.runs.countLiveOnHost(hostId, run.id, liveSince) : 0,
      hostId ? this.vitals.lastFreeDisk(hostId) : null,
    ]);
    const verdict = firstRefusal(
      () => overlapGuard(otherLive, limits),
      () => capacityGuard(liveOnHost, limits),
      () => diskGuard(freeDisk, limits),
    );
    if (verdict.kind === 'skip') return { kind: 'skip', reason: verdict.reason, pause: null };
    if (verdict.kind === 'defer') {
      return {
        kind: 'defer',
        until: Time.fromDate(now).add(Duration.milliseconds(verdict.delayMs)).toDate(),
      };
    }

    // The counts above are a moment old, and the queue dispatches four runs at
    // once: every one of them read the same counts and every one passed, so a
    // cap of one live run per automation launched four. The slot is taken here
    // instead, under the host's lock and against counts read inside it, and the
    // run counts as live from that moment — so the workers that lose the race
    // see it and wait their turn.
    const claimed = await this.runs.claimSlot({
      runId: run.id,
      automationId: automation.id,
      revisionId: automation.revision.id,
      hostId,
      liveRunsPerHost: limits.liveRunsPerHost,
      overlap: limits.overlap,
      liveSince,
      // A claim is only honoured while it is fresher than the run limit, so a
      // process that died between claiming and launching frees its slot.
      claimFloor: Time.fromDate(now).subtract(CLAIM_TTL).toDate(),
      now,
    });
    if (!claimed) {
      return {
        kind: 'defer',
        until: Time.fromDate(now).add(Duration.milliseconds(CLAIM_LOST_DELAY_MS)).toDate(),
      };
    }

    return this.sessionOf(automation, context.event);
  }

  async launch(context: RunTargetContext, launch: RunSessionLaunch): Promise<RunDispatchRef> {
    return this.ownSession(context.run, toLaunchCommand(launch, this.commandProps(context)));
  }

  refusalOf(error: unknown): RunRefusal | null {
    if (error instanceof RunKeyTakenError) return { reason: 'not_launchable', pause: null };
    return runRefusalOf(error instanceof AppError ? error.code : undefined);
  }

  private commandProps({ run, automation, scope }: RunTargetContext) {
    return {
      scope,
      userId: automation.ownerUserId,
      idempotencyKey: runSessionKey(run.id),
      origin: 'automation' as const,
    };
  }

  /**
   * The session a command answered, once it is known to be this run's own: a
   * create answers whatever session holds its key, a person's included.
   */
  private async ownSession(
    run: AutomationRunEntity,
    command: ReturnType<typeof toLaunchCommand> | StartCloudSessionCommand,
  ): Promise<RunDispatchRef> {
    const { sessionId } = await this.commandBus.execute<ICommand, SessionCommandResult>(command);
    const own = await this.runs.findStartedSessionForSystem(run.id, runSessionKey(run.id));
    if (own.isNone() || own.unwrap().sessionId !== sessionId) throw new RunKeyTakenError(run.id);
    return { kind: 'session', sessionId };
  }

  /**
   * The vendor has no agent yet, which is final only once no request can still
   * be on its way to it: until the claim lapses, the run is looked at again.
   */
  private async untilAnswered({ run, now }: RunTargetContext): Promise<RunRecovery> {
    const claimedAt = await this.runs.findClaimedAtForSystem(run.id);
    if (claimedAt.isNone()) return null;
    const until = Time.fromDate(claimedAt.unwrap()).add(CLAIM_TTL);
    return until.isAfter(Time.fromDate(now)) ? { kind: 'defer', until: until.toDate() } : null;
  }

  /** The automation as this run launches it: as it is now, unless a vendor was already asked. */
  private async toLaunch({ run, automation }: RunTargetContext): Promise<AutomationEntity> {
    return (await this.askedOfVendor(run)) ?? automation;
  }

  /** The automation as this run claimed it to ask a vendor; null when none may have been asked. */
  private async askedOfVendor(run: AutomationRunEntity): Promise<AutomationEntity | null> {
    const claimed = await this.automations.findOneClaimedByRunForSystem(run.id);
    if (claimed.isNone()) return null;
    const earlier = claimed.unwrap();
    return isVendorPlace(sessionTargetOf(earlier).revision.place) ? earlier : null;
  }

  /** The session a run that passed every guard starts, or why it cannot. */
  private sessionOf(
    automation: AutomationEntity,
    event: RunTargetContext['event'],
  ): RunTargetDecision<RunSessionLaunch> {
    const { revision } = sessionTargetOf(automation);
    const prompt = composeRunPrompt(revision.prompt, event);
    if (prompt === null) return { kind: 'skip', reason: 'not_launchable', pause: null };
    try {
      return {
        kind: 'launch',
        revisionId: revision.id,
        input: toSessionLaunch(automation, runCheckout(revision.repositories, event), prompt),
      };
    } catch (error) {
      const refusal = this.refusalOf(error);
      if (!refusal) throw error;
      return { kind: 'skip', reason: refusal.reason, pause: refusal.pause };
    }
  }
}
