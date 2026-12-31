import { randomUUID } from 'node:crypto';
import {
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateVersionedEntityProps,
  VersionedAggregateRoot,
} from '@oppenheimer/backend-ddd/domain';
import {
  BOT_CHECK_BACK_ABOUT_MAX,
  BOT_FOLLOW_UP_CONDITION_MAX,
  BOT_FOLLOW_UP_EVIDENCE_MAX,
  BOT_FOLLOW_UP_STATE_MAX,
  type BotFollowUpNotify,
  type BotFollowUpOutcome,
  type BotFollowUpStatus,
  type BotId,
  type OrganizationId,
  type Scope,
} from '@oppenheimer/shared';
import { followUpConditionKey } from './bot-follow-up.policy';

export interface BotFollowUpProps {
  organizationId: OrganizationId;
  botId: BotId;
  /** The turn whose `check_back` call made the promise. */
  originTurnId: string;
  /** The conversation that turn ran in: where the person was told about it. */
  conversationId: string;
  /** What the bot looks at, in its words, with the ids it needs. */
  target: string;
  /** What counts as done; null when the bot named none (it decides at each look). */
  condition: string | null;
  /** `followUpConditionKey(target, condition)`: one active row per key and bot. */
  conditionKey: string;
  notify: BotFollowUpNotify;
  status: BotFollowUpStatus;
  /** How many looks were claimed, each one turn. */
  looks: number;
  /** When the next look, or the expiry, is due; null once it ended. */
  nextCheckAt: Date | null;
  deadlineAt: Date;
  lastCheckedAt: Date | null;
  lastOutcome: BotFollowUpOutcome | null;
  /** The newest state a look verified; a look that could not verify leaves it. */
  lastVerifiedState: string | null;
  lastVerifiedAt: Date | null;
  /** What the look that found the condition met saw. */
  evidence: string | null;
  /** The promising turn's credential scopes; null for a browser session. */
  credentialScopes: readonly Scope[] | null;
  timeZone: string | null;
  endedAt: Date | null;
}

/**
 * One follow-up a bot promised: what it looks at, what counts as done, when
 * the person hears, its deadline, and where its checks stand. Written at the
 * version it was loaded at: a look's report, a due job, the person's cancel
 * and the expiry can race, and only one moves it at a time.
 */
export class BotFollowUpEntity extends VersionedAggregateRoot<BotFollowUpProps> {
  static create(create: CreateVersionedEntityProps<BotFollowUpProps>): BotFollowUpEntity {
    const followUp = new BotFollowUpEntity(create);
    followUp.validate();
    return followUp;
  }

  /** A bot promises to follow something up. Nothing is due until its first look is scheduled. */
  static start(props: {
    organizationId: OrganizationId;
    botId: BotId;
    originTurnId: string;
    conversationId: string;
    target: string;
    condition: string | null;
    notify: BotFollowUpNotify;
    deadlineAt: Date;
    credentialScopes: readonly Scope[] | null;
    timeZone: string | null;
    now: Date;
  }): BotFollowUpEntity {
    const target = props.target.trim();
    const condition = props.condition?.trim() || null;
    return BotFollowUpEntity.create({
      id: randomUUID(),
      createdAt: props.now,
      updatedAt: props.now,
      props: {
        organizationId: props.organizationId,
        botId: props.botId,
        originTurnId: props.originTurnId,
        conversationId: props.conversationId,
        target,
        condition,
        conditionKey: followUpConditionKey(target, condition),
        notify: props.notify,
        status: 'active',
        looks: 0,
        nextCheckAt: null,
        deadlineAt: props.deadlineAt,
        lastCheckedAt: null,
        lastOutcome: null,
        lastVerifiedState: null,
        lastVerifiedAt: null,
        evidence: null,
        credentialScopes: props.credentialScopes,
        timeZone: props.timeZone,
        endedAt: null,
      },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get botId(): BotId {
    return this.props.botId;
  }
  get originTurnId(): string {
    return this.props.originTurnId;
  }
  get conversationId(): string {
    return this.props.conversationId;
  }
  get target(): string {
    return this.props.target;
  }
  get condition(): string | null {
    return this.props.condition;
  }
  get conditionKey(): string {
    return this.props.conditionKey;
  }
  get notify(): BotFollowUpNotify {
    return this.props.notify;
  }
  get status(): BotFollowUpStatus {
    return this.props.status;
  }
  get active(): boolean {
    return this.props.status === 'active';
  }
  get looks(): number {
    return this.props.looks;
  }
  get nextCheckAt(): Date | null {
    return this.props.nextCheckAt;
  }
  get deadlineAt(): Date {
    return this.props.deadlineAt;
  }
  get lastCheckedAt(): Date | null {
    return this.props.lastCheckedAt;
  }
  get lastOutcome(): BotFollowUpOutcome | null {
    return this.props.lastOutcome;
  }
  get lastVerifiedState(): string | null {
    return this.props.lastVerifiedState;
  }
  get lastVerifiedAt(): Date | null {
    return this.props.lastVerifiedAt;
  }
  get evidence(): string | null {
    return this.props.evidence;
  }
  get credentialScopes(): readonly Scope[] | null {
    return this.props.credentialScopes;
  }
  get timeZone(): string | null {
    return this.props.timeZone;
  }
  get endedAt(): Date | null {
    return this.props.endedAt;
  }

  /** The job after it was staged: when it is due. */
  scheduled(at: Date): void {
    this.requireActive();
    this.props.nextCheckAt = at;
  }

  /** A due look is taken: the count moves, and the next job is due at `nextAt`. */
  claimLook(nextAt: Date): void {
    this.requireActive();
    this.props.looks += 1;
    this.props.nextCheckAt = nextAt;
    this.validate();
  }

  /**
   * What a look found. A state it saw (`unchanged`, `changed`, `done`) is the
   * last verified one; a look that could not verify keeps the one before. A
   * success ends it.
   */
  record(
    outcome: BotFollowUpOutcome,
    found: { state: string | null; evidence: string | null },
    now: Date,
  ): void {
    this.requireActive();
    this.props.lastCheckedAt = now;
    this.props.lastOutcome = outcome;
    const state = found.state?.trim() || null;
    if (outcome !== 'unverified' && state) {
      this.props.lastVerifiedState = state;
      this.props.lastVerifiedAt = now;
    }
    if (outcome === 'done') {
      this.props.evidence = found.evidence?.trim() || state;
      this.end('completed', now);
    }
    this.validate();
  }

  /** The person, the bot, or its owner losing access stops it. */
  cancel(now: Date): void {
    this.requireActive();
    this.end('cancelled', now);
  }

  /** Its deadline passed without a verified success. */
  expire(now: Date): void {
    this.requireActive();
    this.end('expired', now);
  }

  private end(status: Exclude<BotFollowUpStatus, 'active'>, now: Date): void {
    this.props.status = status;
    this.props.endedAt = now;
    this.props.nextCheckAt = null;
    this.validate();
  }

  private requireActive(): void {
    if (!this.active) throw new ArgumentInvalidException('Only an active follow-up moves on');
  }

  public validate(): void {
    const { props } = this;
    if (!props.organizationId || !props.botId || !props.originTurnId || !props.conversationId) {
      throw new ArgumentNotProvidedException('A follow-up is a bot’s promise in a conversation');
    }
    const within = (text: string | null, max: number) =>
      text === null || (text.length > 0 && Array.from(text).length <= max);
    if (!props.target || !within(props.target, BOT_CHECK_BACK_ABOUT_MAX)) {
      throw new ArgumentInvalidException('A follow-up names what it looks at');
    }
    if (!within(props.condition, BOT_FOLLOW_UP_CONDITION_MAX)) {
      throw new ArgumentInvalidException('A condition is at most a few sentences');
    }
    if (!within(props.lastVerifiedState, BOT_FOLLOW_UP_STATE_MAX)) {
      throw new ArgumentInvalidException('A verified state is at most a few sentences');
    }
    if (!within(props.evidence, BOT_FOLLOW_UP_EVIDENCE_MAX)) {
      throw new ArgumentInvalidException('Evidence is at most a paragraph');
    }
    if (props.looks < 0) throw new ArgumentInvalidException('Looks are never negative');
    if ((props.status === 'active') !== (props.endedAt === null)) {
      throw new ArgumentInvalidException('Only an ended follow-up says when it ended');
    }
    if (props.status !== 'active' && props.nextCheckAt !== null) {
      throw new ArgumentInvalidException('An ended follow-up has nothing due');
    }
    if ((props.lastVerifiedState === null) !== (props.lastVerifiedAt === null)) {
      throw new ArgumentInvalidException('A verified state says when it was verified');
    }
  }
}
