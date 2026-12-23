import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, type ICommand } from '@nestjs/cqrs';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import { hostHeldBy, isVendorPlace } from '@oppenheimer/shared/automations';
import type { HostVitalsPort } from '../../hosts/application/host-vitals.port';
import { HOST_VITALS } from '../../hosts/hosts.di-tokens';
import type { SessionCommandResult } from '../../sessions/domain/session-command.types';
import type {
  AutomationRunTargetPort,
  EarlierLaunch,
  RunTargetContext,
  RunTargetDecision,
} from '../application/automation-run-target.port';
import { toLaunchCommand, toSessionLaunch } from '../application/run-session-launch.factory';
import { sessionTargetOf } from '../application/session-target.policy';
import { AUTOMATION_REPOSITORY, AUTOMATION_RUN_REPOSITORY } from '../automations.di-tokens';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationEntity } from '../domain/automation.entity';
import type { RunDispatchRef, RunSessionLaunch } from '../domain/automation.types';
import type { AutomationRunEntity } from '../domain/automation-run.entity';
import { capacityGuard, diskGuard, firstRefusal, overlapGuard } from '../domain/fire-guard.policy';
import { composeRunPrompt, runCheckout, runSessionKey } from '../domain/run-launch.policy';
import { type RunRefusal, runRefusalOf } from '../domain/run-refusal.policy';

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
 * edited or moved to a host in between changes the next run, not this one,
 * and one paused or deleted stops the next run, not this one.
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
   * `findLaunched` is the whole answer there.
   */
  async mayHaveLaunched(run: AutomationRunEntity): Promise<boolean> {
    return (await this.askedOfVendor(run)) !== null;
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
    const { run, automation, scope } = context;
    const result = await this.commandBus.execute<ICommand, SessionCommandResult>(
      toLaunchCommand(launch, {
        scope,
        userId: automation.ownerUserId,
        idempotencyKey: runSessionKey(run.id),
        origin: 'automation',
      }),
    );
    return { kind: 'session', sessionId: result.sessionId };
  }

  refusalOf(error: unknown): RunRefusal | null {
    return runRefusalOf(error instanceof AppError ? error.code : undefined);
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
