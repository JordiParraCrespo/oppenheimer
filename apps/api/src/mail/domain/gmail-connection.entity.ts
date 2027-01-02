import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  GMAIL_LABEL_MAX,
  type GmailWatchState,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import { GmailConnectionChangedDomainEvent } from './events/gmail-connection-changed.domain-event';
import { type GmailWatchCheck, watchStateOf } from './mail-watch.policy';

export type GmailConnectionStatus = 'active' | 'revoked';

export interface GmailConnectionProps {
  organizationId: OrganizationId;
  /** Whose Gmail it is. Only they, and their bots, use it. */
  userId: UserId;
  /** Google's `sub`: what tells one account from another, whatever its address becomes. */
  googleSubject: string;
  accountEmail: string;
  /** What the person and their bots call it: "Personal", "Work". */
  label: string;
  /** The refresh token, sealed under the mail key; never in the clear at rest. */
  refreshTokenSealed: Buffer;
  scopes: string[];
  status: GmailConnectionStatus;
  /** When Google dropped the grant; null while the account is active. */
  disconnectedAt?: Date | null;
  /**
   * Where the poll for a watching routine last read the mailbox's history;
   * null until a routine first watches it. Written only by
   * the poll, never by a save.
   */
  historyId?: string | null;
  /** How the poll last went for it, when it was read with it; null before any read. */
  watchCheck?: GmailWatchCheck | null;
}

/** What a fresh grant from Google says about the account it is for. */
export interface GmailGrantProps {
  googleSubject: string;
  accountEmail: string;
  refreshTokenSealed: Buffer;
  scopes: string[];
}

/**
 * One of a person's Gmail accounts: a grant
 * of their own, separate from Google sign-in and from the calendar's. Nothing
 * of the mailbox is stored, only what it takes to reach it.
 */
export class GmailConnectionEntity extends AggregateRoot<GmailConnectionProps> {
  static create(create: CreateEntityProps<GmailConnectionProps>): GmailConnectionEntity {
    return new GmailConnectionEntity(create);
  }

  static connect(props: Omit<GmailConnectionProps, 'status'>): GmailConnectionEntity {
    return new GmailConnectionEntity({
      id: randomUUID(),
      props: { ...props, status: 'active' },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get googleSubject(): string {
    return this.props.googleSubject;
  }
  get accountEmail(): string {
    return this.props.accountEmail;
  }
  get label(): string {
    return this.props.label;
  }
  get refreshTokenSealed(): Buffer {
    return this.props.refreshTokenSealed;
  }
  get scopes(): string[] {
    return [...this.props.scopes];
  }
  get status(): GmailConnectionStatus {
    return this.props.status;
  }
  get disconnectedAt(): Date | null {
    return this.props.disconnectedAt ?? null;
  }
  get historyId(): string | null {
    return this.props.historyId ?? null;
  }
  get watchCheck(): GmailWatchCheck | null {
    return this.props.watchCheck ?? null;
  }

  /** How it stands for the routines watching it, as of `now` (`watchStateOf`). */
  watchStateAt(now: Date): GmailWatchState {
    return watchStateOf(this.props.status, this.watchCheck, now);
  }

  get isActive(): boolean {
    return this.props.status === 'active';
  }

  /** Google said the grant is gone; Settings offers Reconnect. */
  revoke(now: Date): void {
    if (!this.isActive) return;
    this.props.status = 'revoked';
    this.props.disconnectedAt = now;
    this.setUpdatedAt(now);
    this.raiseChanged();
  }

  /**
   * The same account granted again (Reconnect, or connecting it a second
   * time): the new grant replaces the old one and the account is active
   * again. Its label stays.
   */
  reconnect(grant: GmailGrantProps, now: Date): void {
    this.props.googleSubject = grant.googleSubject;
    this.props.accountEmail = grant.accountEmail;
    this.props.refreshTokenSealed = grant.refreshTokenSealed;
    this.props.scopes = [...grant.scopes];
    const wasRevoked = !this.isActive;
    this.props.status = 'active';
    this.props.disconnectedAt = null;
    this.setUpdatedAt(now);
    if (wasRevoked) this.raiseChanged();
  }

  private raiseChanged(): void {
    this.addEvent(
      new GmailConnectionChangedDomainEvent({ aggregateId: this.id, userId: this.userId }),
    );
  }

  /** A blank label falls back to the address, so a bot can always name the account. */
  rename(label: string, now: Date): void {
    const trimmed = label.trim();
    this.props.label = trimmed || this.props.accountEmail.slice(0, GMAIL_LABEL_MAX);
    this.validate();
    this.setUpdatedAt(now);
  }

  public validate(): void {
    const { label } = this.props;
    if (!label || label.length > GMAIL_LABEL_MAX) {
      throw new ArgumentInvalidException(`label must be 1 to ${GMAIL_LABEL_MAX} characters`);
    }
  }
}
