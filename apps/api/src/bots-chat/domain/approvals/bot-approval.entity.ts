import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  BOT_APPROVAL_NOTE_MAX,
  BOT_APPROVAL_STATUSES,
  type BotApprovalDecision,
  type BotApprovalReach,
  type BotApprovalStatus,
  type BotId,
  type OrganizationId,
  type Scope,
  type SessionId,
  type UserId,
} from '@oppenheimer/shared';
import { BotApprovalChangedDomainEvent } from '../events/bot-approval-changed.domain-event';
import { type BotStepCause, causeWords } from '../messages/bot-step-cause.policy';
import { currentToolCall } from '../tools/bot-tool-names.policy';
import { clipped } from '../tools/bot-tool-text.policy';
import { BotToolPermissionEntity, type BotToolSubject } from './bot-tool-permission.entity';
import { decisionsFor, permissionNameOf, reachesFor } from './bot-tool-permission.policy';

export interface BotApprovalProps {
  organizationId: OrganizationId;
  botId: BotId;
  /** The turn whose tool call asked. */
  turnId: string;
  /** The asking tool, as the bot knows it (`sessions_start`). */
  tool: string;
  /** The call's input exactly as the tool validated it: what runs on a yes, and nothing else. */
  input: Record<string, unknown>;
  /** What will happen, in words, built by the tool from its input. */
  summary: string;
  /** The one thing the call acts on, when the tool names one: what "Always allow for …" covers. */
  subject: BotToolSubject | null;
  /** The call sends data out of Oppenheimer; the card says so. */
  sharesOutside: boolean;
  /** The tool is decided call by call: the card offers this call only. */
  perCallOnly: boolean;
  /** Why the card is up, when the call alone does not say: a rule, Auto's reviewer, a check that could not be made, or what a host refused. */
  reviewNote: string | null;
  /** The same as a code, for a client that says it in its own language; null on a card from before the codes. */
  reviewCause: BotStepCause | null;
  /** How far the yes went; null while pending and on any other outcome. */
  reach: BotApprovalReach | null;
  status: BotApprovalStatus;
  /** The tool's answer once it ran on a yes; null before, and for a no. */
  result: string | null;
  /** The session the call started, wrote to or answered when it ran on the yes, or may have when nothing confirmed it; null when it reached none. */
  sessionId: SessionId | null;
  /** The person's note with a no. */
  note: string | null;
  /** Who decided; null while pending, once expired, or once that account is gone. */
  decidedByUserId: UserId | null;
  /** The deciding credential's scopes; null for a browser session (or while pending). */
  decidedWithScopes: readonly Scope[] | null;
  decidedAt: Date | null;
  /**
   * When a worker began a write outside Oppenheimer that cannot be sent twice
   * (`BotApprovalRepositoryPort.startCall`). Null for a call that has not got
   * there, and for every call that is safe to run again.
   */
  callStartedAt: Date | null;
}

/** How long a card's summary may be: a sentence or two, never the whole task. */
export const BOT_APPROVAL_SUMMARY_MAX = 500;
/** How much of the tool's answer an approval keeps. */
export const BOT_APPROVAL_RESULT_MAX = 2_000;
/** How long the line saying why a call waits may be. */
export const BOT_APPROVAL_REVIEW_NOTE_MAX = 400;

/**
 * One call of an asking tool waiting for the bot's owner (the Needs input
 * card). It is decided once: `pending` moves to `approved`,
 * `denied` or `expired`, and an approved call that did not do its work, or that
 * nothing confirmed did, ends `failed`. Approved with no result yet is a call
 * running. The status it was loaded in is what its next write is conditioned
 * on, so two clicks, or a click and a new message, never both decide it.
 */
export class BotApprovalEntity extends AggregateRoot<BotApprovalProps> {
  private loadedStatus: BotApprovalStatus;

  constructor(create: CreateEntityProps<BotApprovalProps>) {
    super(create);
    this.loadedStatus = create.props.status;
  }

  static create(create: CreateEntityProps<BotApprovalProps>): BotApprovalEntity {
    return new BotApprovalEntity(create);
  }

  static request(props: {
    organizationId: OrganizationId;
    botId: BotId;
    turnId: string;
    tool: string;
    input: Record<string, unknown>;
    summary: string;
    subject?: BotToolSubject | null;
    sharesOutside?: boolean;
    perCallOnly?: boolean;
    because?: BotStepCause | null;
  }): BotApprovalEntity {
    const { because = null, ...call } = props;
    const approval = new BotApprovalEntity({
      id: randomUUID(),
      props: {
        ...call,
        summary: clipped(props.summary.trim(), BOT_APPROVAL_SUMMARY_MAX),
        subject: props.subject ?? null,
        sharesOutside: props.sharesOutside ?? false,
        perCallOnly: props.perCallOnly ?? false,
        reviewNote: because ? clipped(causeWords(because), BOT_APPROVAL_REVIEW_NOTE_MAX) : null,
        reviewCause: because,
        reach: null,
        status: 'pending',
        result: null,
        sessionId: null,
        note: null,
        decidedByUserId: null,
        decidedWithScopes: null,
        decidedAt: null,
        callStartedAt: null,
      },
    });
    approval.validate();
    approval.announce('raised');
    return approval;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get botId(): BotId {
    return this.props.botId;
  }
  get turnId(): string {
    return this.props.turnId;
  }
  get tool(): string {
    return this.props.tool;
  }
  get input(): Record<string, unknown> {
    return this.props.input;
  }
  get summary(): string {
    return this.props.summary;
  }
  get status(): BotApprovalStatus {
    return this.props.status;
  }
  /** Whether it still waits for its answer: one already decided, or put away, takes none. */
  get isPending(): boolean {
    return this.props.status === 'pending';
  }
  get statusAtLoad(): BotApprovalStatus {
    return this.loadedStatus;
  }
  get result(): string | null {
    return this.props.result;
  }
  get sessionId(): SessionId | null {
    return this.props.sessionId;
  }
  get subject(): BotToolSubject | null {
    return this.props.subject;
  }
  get sharesOutside(): boolean {
    return this.props.sharesOutside;
  }
  get perCallOnly(): boolean {
    return this.props.perCallOnly;
  }
  get reviewNote(): string | null {
    return this.props.reviewNote;
  }

  get reviewCause(): BotStepCause | null {
    return this.props.reviewCause;
  }
  get reach(): BotApprovalReach | null {
    return this.props.reach;
  }
  /** How far a yes may reach for this call: this call, its subject, the tool. */
  get reaches(): BotApprovalReach[] {
    return reachesFor(
      { name: this.props.tool, asks: true, perCallOnly: this.props.perCallOnly },
      this.props.subject,
    );
  }
  /** What the card offers, in order (`decisionsFor`): the only decisions it accepts. */
  get availableDecisions(): BotApprovalDecision[] {
    return decisionsFor(this.reaches);
  }
  get note(): string | null {
    return this.props.note;
  }
  get decidedByUserId(): UserId | null {
    return this.props.decidedByUserId;
  }
  get decidedWithScopes(): readonly Scope[] | null {
    return this.props.decidedWithScopes;
  }
  /** Approved and not run yet: its job is queued or running. */
  get running(): boolean {
    return this.props.status === 'approved' && this.props.result === null;
  }
  get decidedAt(): Date | null {
    return this.props.decidedAt;
  }
  get callStartedAt(): Date | null {
    return this.props.callStartedAt;
  }

  /**
   * The owner said yes, through a credential with these scopes (null for a
   * browser session), reaching as far as `reach`: this call, every call on
   * its subject, or every call of the tool. Only a reach the card offers.
   * Only a pending approval is decided; it then runs.
   */
  approve(
    userId: UserId,
    now: Date,
    scopes: readonly Scope[] | null = null,
    reach: BotApprovalReach = 'once',
  ): void {
    if (!this.reaches.includes(reach)) {
      throw new ArgumentInvalidException(`This approval cannot reach "${reach}"`);
    }
    this.decide('approved', userId, now, scopes);
    this.props.reach = reach;
  }

  /**
   * What a yes past this call leaves standing: "Always
   * allow" sets the tool to Allow for the bot; "Always allow for …" grants it
   * on the call's subject. Null for a yes to this call only, and for a no.
   * A card raised under a tool's old name leaves the setting on its new one.
   * For a tool kept apart per place it stands at the call's place only
   * (`permissionNameOf`): a yes to a cloud start allows no start on a host.
   * A call whose place cannot be read leaves nothing standing.
   */
  standing(): BotToolPermissionEntity | null {
    const { organizationId, botId, decidedByUserId: userId, subject } = this.props;
    const current = currentToolCall({ tool: this.props.tool, input: this.props.input });
    const tool = permissionNameOf(current.tool, current.input);
    if (this.props.status !== 'approved' || tool === null) return null;
    if (this.props.reach === 'tool') {
      return BotToolPermissionEntity.decide({
        organizationId,
        botId,
        tool,
        decision: 'allow',
        userId,
      });
    }
    if (this.props.reach === 'subject' && subject) {
      return BotToolPermissionEntity.grant({ organizationId, botId, tool, subject, userId });
    }
    return null;
  }

  /** The owner said no, with what they added. Only a pending approval is decided. */
  deny(
    userId: UserId,
    now: Date,
    note?: string | null,
    scopes: readonly Scope[] | null = null,
  ): void {
    this.decide('denied', userId, now, scopes);
    const trimmed = note?.trim();
    this.props.note = trimmed ? clipped(trimmed, BOT_APPROVAL_NOTE_MAX) : null;
  }

  /** The owner wrote to the bot instead of answering: the card is gone, nobody decided. */
  expire(now: Date): void {
    this.requirePending();
    this.props.status = 'expired';
    this.props.decidedAt = now;
    this.announce('expired: the owner wrote to the bot instead');
  }

  /**
   * What the call answered when it ran on the yes, and the session it
   * reached. One that did not do its work (`approvedCallFailure`) ends it
   * `failed`, and keeps its session: text the host never confirmed may be in
   * that terminal, and the person has to look. Once.
   */
  recordResult(result: string, failed: boolean, sessionId: SessionId | null = null): void {
    if (!this.running) {
      throw new ArgumentInvalidException(`A ${this.props.status} approval has nothing running`);
    }
    this.props.result = clipped(result, BOT_APPROVAL_RESULT_MAX);
    this.props.sessionId = sessionId;
    if (failed) this.props.status = 'failed';
    this.announce(failed ? 'its call failed' : 'its call ran');
  }

  /** This worker's claim on the call's outside write landed: the result is now its to write. */
  holdCall(at: Date): void {
    this.props.callStartedAt = at;
  }

  /** The write that stored this instance landed: its next one is conditioned on what it holds now. */
  markPersisted(): void {
    this.loadedStatus = this.props.status;
  }

  private decide(
    status: 'approved' | 'denied',
    userId: UserId,
    now: Date,
    scopes: readonly Scope[] | null,
  ): void {
    this.requirePending();
    if (!userId) throw new ArgumentNotProvidedException('Somebody decides an approval');
    this.props.status = status;
    this.props.decidedByUserId = userId;
    this.props.decidedWithScopes = scopes ? [...scopes] : null;
    this.props.decidedAt = now;
    this.announce(status);
  }

  /** The approval moved: the workspace's consoles re-read what lists it. */
  private announce(what: string): void {
    this.addEvent(
      new BotApprovalChangedDomainEvent({
        aggregateId: this.id,
        organizationId: this.props.organizationId,
        botId: this.props.botId,
        status: this.props.status,
        reason: `bot ${this.props.botId}: approval ${this.id} ${what}`,
      }),
    );
  }

  private requirePending(): void {
    if (!this.isPending) {
      throw new ArgumentInvalidException(`The approval is already ${this.props.status}`);
    }
  }

  public validate(): void {
    const { props } = this;
    if (!props.organizationId || !props.botId || !props.turnId) {
      throw new ArgumentNotProvidedException('An approval belongs to a turn of a bot');
    }
    if (!props.tool) throw new ArgumentNotProvidedException('An approval is for a tool');
    if (!props.summary) throw new ArgumentNotProvidedException('An approval says what will happen');
    if (!BOT_APPROVAL_STATUSES.includes(props.status)) {
      throw new ArgumentInvalidException(`${props.status} is not an approval status`);
    }
  }
}
