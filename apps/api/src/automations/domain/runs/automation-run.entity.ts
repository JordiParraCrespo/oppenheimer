import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import type { AutomationId, OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import type {
  AutomationRunCause,
  AutomationRunOutcome,
  AutomationSkipReason,
} from '@oppenheimer/shared/automations';
import type { RunDispatchRef } from '../automation.types';
import { AutomationRunChangedDomainEvent } from '../events/automation-run-changed.domain-event';

/** The outcomes the hourly caps count: a firing in the window that was not skipped or expired. */
export const COUNTED_RUN_OUTCOMES = [
  'pending',
  'dispatched',
] as const satisfies readonly AutomationRunOutcome[];

/** The outcomes a refusal gives a run: it became nothing, and a session that did start overrules it. */
const REFUSED_RUN_OUTCOMES = [
  'skipped',
  'expired',
] as const satisfies readonly AutomationRunOutcome[];

/**
 * The outcomes a stored run may have for `next` to be written over it. Another
 * job may have settled the run first, and that stands, except that a session
 * that did start is recorded over a skip or an expiry.
 */
export function outcomesGivingWayTo(next: AutomationRunOutcome): AutomationRunOutcome[] {
  return next === 'dispatched' ? ['pending', ...REFUSED_RUN_OUTCOMES] : ['pending'];
}

/**
 * Why a run happened, in words that outlive the event it came from: the
 * frames' "PR #124 opened by jordiparra", "Schedule", "Manual run". Copied when
 * the run is created, because the event itself is kept 30 days and a run's
 * history longer.
 */
export interface RunCauseSummary {
  /** "Pull request opened", "Label added · bug", "Schedule", "Manual run". */
  label: string;
  /** A sentence under the label: the PR's title, "Daily run", "Started from the automation page". */
  text: string;
  /** `acme/xrp-mobile#124`, a short sha, a tag. */
  ref?: string;
  actor?: string;
  url?: string;
  /** The catalog event type, or `schedule` / `manual`. */
  eventType: string;
}

/**
 * What was posted to a routine's webhook, as its run keeps it: the body as
 * text, cut to `WEBHOOK_BODY_KEPT_CHARS`, and its content type. Untrusted:
 * it reaches the bot inside the outside-data envelope only.
 */
export interface RunWebhookPayload {
  contentType: string | null;
  body: string;
  bodyTruncated: boolean;
}

export interface AutomationRunProps {
  organizationId: OrganizationId;
  automationId: AutomationId;
  revisionId: string;
  triggerId: string | null;
  cause: AutomationRunCause;
  /** What makes a firing unique: a delivery, a schedule slot, a Run now request. */
  causeKey: string;
  causeSummary: RunCauseSummary;
  inboundEventId: string | null;
  /** What a webhook run was posted; null for every other cause. */
  webhookPayload: RunWebhookPayload | null;
  scheduledFor: Date | null;
  outcome: AutomationRunOutcome;
  skipReason: AutomationSkipReason | null;
  /** When the dispatcher may next look at it: now, or later for a deferral. */
  availableAt: Date;
  attempts: number;
  sessionId: SessionId | null;
  /** The bot turn a routine's run queued; never set with `sessionId`. */
  botTurnId: string | null;
  requestedByUserId: UserId | null;
  dispatchedAt: Date | null;
}

export type NewRunProps = Omit<
  AutomationRunProps,
  | 'outcome'
  | 'skipReason'
  | 'availableAt'
  | 'attempts'
  | 'sessionId'
  | 'botTurnId'
  | 'dispatchedAt'
  | 'webhookPayload'
> & { webhookPayload?: RunWebhookPayload | null };

/**
 * One firing of an automation, and what became of it before a session existed.
 * Once it is dispatched, how the run goes is the session's turn to say;
 * this aggregate only ever records why it happened and what the guards decided.
 */
export class AutomationRunEntity extends AggregateRoot<AutomationRunProps> {
  static create(create: CreateEntityProps<AutomationRunProps>): AutomationRunEntity {
    return new AutomationRunEntity(create);
  }

  /** A firing the dispatcher owes a look at. */
  static fire(props: NewRunProps, now: Date): AutomationRunEntity {
    const run = AutomationRunEntity.pending(props, now);
    run.changed('the automation fired');
    return run;
  }

  /**
   * A firing a guard refused before it was ever queued. Recorded, never
   * silent: its one event says skipped, never the pending it never was.
   */
  static skipped(props: NewRunProps, reason: AutomationSkipReason, now: Date): AutomationRunEntity {
    const run = AutomationRunEntity.pending(props, now);
    run.skip(reason, now);
    return run;
  }

  private static pending(props: NewRunProps, now: Date): AutomationRunEntity {
    return new AutomationRunEntity({
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      props: {
        ...props,
        webhookPayload: props.webhookPayload ?? null,
        outcome: 'pending',
        skipReason: null,
        availableAt: now,
        attempts: 0,
        sessionId: null,
        botTurnId: null,
        dispatchedAt: null,
      },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get automationId(): AutomationId {
    return this.props.automationId;
  }
  get revisionId(): string {
    return this.props.revisionId;
  }
  get triggerId(): string | null {
    return this.props.triggerId;
  }
  get cause(): AutomationRunCause {
    return this.props.cause;
  }
  get causeKey(): string {
    return this.props.causeKey;
  }
  get causeSummary(): RunCauseSummary {
    return this.props.causeSummary;
  }
  get inboundEventId(): string | null {
    return this.props.inboundEventId;
  }
  get webhookPayload(): RunWebhookPayload | null {
    return this.props.webhookPayload;
  }
  get scheduledFor(): Date | null {
    return this.props.scheduledFor;
  }
  get outcome(): AutomationRunOutcome {
    return this.props.outcome;
  }
  get skipReason(): AutomationSkipReason | null {
    return this.props.skipReason;
  }
  get availableAt(): Date {
    return this.props.availableAt;
  }
  get attempts(): number {
    return this.props.attempts;
  }
  get sessionId(): SessionId | null {
    return this.props.sessionId;
  }
  get botTurnId(): string | null {
    return this.props.botTurnId;
  }
  get requestedByUserId(): UserId | null {
    return this.props.requestedByUserId;
  }
  get dispatchedAt(): Date | null {
    return this.props.dispatchedAt;
  }
  get isPending(): boolean {
    return this.props.outcome === 'pending';
  }

  skip(reason: AutomationSkipReason, now: Date): void {
    this.assertPending();
    this.props.outcome = 'skipped';
    this.props.skipReason = reason;
    this.setUpdatedAt(now);
    this.changed(`the run was skipped: ${reason}`);
  }

  expire(now: Date): void {
    this.assertPending();
    this.props.outcome = 'expired';
    this.setUpdatedAt(now);
    this.changed('the run expired before it could start');
  }

  /** Not now: look again at `until`. Counts as an attempt. */
  defer(until: Date, now: Date): void {
    this.assertPending();
    this.props.availableAt = until;
    this.props.attempts += 1;
    this.setUpdatedAt(now);
    this.changed('the run was deferred');
  }

  /**
   * What the run launched exists. `revisionId` is the revision it was launched
   * with, which is what actually ran: the current one at dispatch, or the one
   * a vendor had already been asked for.
   */
  dispatched(ref: RunDispatchRef, revisionId: string, now: Date): void {
    this.assertPending();
    this.props.revisionId = revisionId;
    this.props.outcome = 'dispatched';
    switch (ref.kind) {
      case 'session':
        this.props.sessionId = ref.sessionId;
        break;
      case 'bot_turn':
        this.props.botTurnId = ref.turnId;
        break;
    }
    this.props.dispatchedAt = now;
    this.setUpdatedAt(now);
    this.changed(
      ref.kind === 'session' ? 'the run started its session' : 'the run queued its turn',
    );
  }

  /** One per write, however many steps it took; `skipped` never raises the pending it skips. */
  private changed(reason: string): void {
    if (this.domainEvents.some((event) => event instanceof AutomationRunChangedDomainEvent)) return;
    this.addEvent(
      new AutomationRunChangedDomainEvent({
        aggregateId: this.id,
        reason,
        organizationId: this.props.organizationId,
        automationId: this.props.automationId,
        outcome: this.props.outcome,
        skipReason: this.props.skipReason,
      }),
    );
  }

  private assertPending(): void {
    if (this.props.outcome !== 'pending') {
      throw new ArgumentInvalidException(`Run ${this.id} is already ${this.props.outcome}`);
    }
  }

  public validate(): void {
    if (!this.props.causeKey) throw new ArgumentInvalidException('A run needs a cause key');
  }
}
