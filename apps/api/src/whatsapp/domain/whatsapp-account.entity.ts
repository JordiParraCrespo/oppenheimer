import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  type BotId,
  type HostId,
  type OrganizationId,
  type UserId,
  WHATSAPP_LABEL_MAX,
  type WhatsappAccountStatus,
} from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { WhatsappConnectionChangedDomainEvent } from './events/whatsapp-connection-changed.domain-event';
import { sameWhatsappNumber } from './whatsapp-number.policy';
import {
  generateWhatsappOwnerCode,
  hashWhatsappOwnerCode,
  isWhatsappPhoneJid,
  WHATSAPP_OWNER_CODE_ATTEMPTS,
  WHATSAPP_OWNER_CODE_TTL_MS,
} from './whatsapp-owner-code.policy';

export interface WhatsappAccountProps {
  organizationId: OrganizationId;
  /** Whose number it is. Only they, and their bots, read and write in it. */
  userId: UserId;
  /** The host whose runner holds the linked device and its keys. One device per host. */
  hostId: HostId;
  /** What the person and their bots call it: "Spare", "Shop". */
  label: string;
  status: WhatsappAccountStatus;
  /** The paired number's JID, once paired. */
  phone: string | null;
  /** The paired account's own WhatsApp name. */
  displayName: string | null;
  /** The QR code to scan while pairing, and when it stops being valid. */
  qr: string | null;
  qrExpiresAt: Date | null;
  /** Why it is logged out or unlinked, in the runner's words. */
  statusReason: string | null;
  /**
   * When the paired number was lost (logged out, or its host no longer holds
   * its keys); null while it is linked, and for a number never paired.
   */
  disconnectedAt: Date | null;
  /**
   * The Oppenheimer bot that answers the owner here by default; null while
   * none does. A switch by name ("Shop: …") overrides it per chat.
   */
  answeringBotId: BotId | null;
  /** The owner's own number, as its JID, once the code sent to it was entered. */
  ownerPhone: string | null;
  /** The number a code was sent to, its SHA-256 and when it stops working; all null when none waits. */
  ownerPendingPhone: string | null;
  ownerCodeHash: string | null;
  ownerCodeExpiresAt: Date | null;
  /** Wrong codes entered for the waiting one. */
  ownerCodeAttempts: number;
  /** When the owner was last confirmed, by their code or by "It's me"; null with no owner. */
  ownerConfirmedAt: Date | null;
  /**
   * When WhatsApp said the owner's number moved to another phone, after they
   * were last confirmed: their messages are held, and nothing is sent
   * to them, until they confirm again. Null while it has not.
   */
  ownerMovedAt: Date | null;
  /** When the held owner was last told so in their chat, at most once a day. */
  ownerMovedToldAt: Date | null;
}

/** What entering a code came to (`confirmOwner`). */
export type WhatsappOwnerConfirmation = 'confirmed' | 'wrong' | 'expired' | 'locked' | 'none';

/** What the runner reported about its device (`whatsapp.state`). */
export interface WhatsappDeviceReport {
  state: WhatsappAccountStatus;
  qr?: string;
  qrExpiresAt?: Date;
  phone?: string;
  name?: string;
  reason?: string;
}

/**
 * A number the person owns, joined as a WhatsApp linked device by the runner on
 * one of their hosts. The keys stay on the host; this is what the control plane
 * knows of it: where it lives, what it is called, and how the host last said it
 * stands.
 */
export class WhatsappAccountEntity extends AggregateRoot<WhatsappAccountProps> {
  /** A report of another paired number forgot the owner: the next save writes that. */
  private forgotOwner = false;

  static create(create: CreateEntityProps<WhatsappAccountProps>): WhatsappAccountEntity {
    return new WhatsappAccountEntity(create);
  }

  /** A new number on a host, waiting for the phone to scan its first QR code. */
  static link(props: {
    organizationId: OrganizationId;
    userId: UserId;
    hostId: HostId;
    label: string;
  }): WhatsappAccountEntity {
    return new WhatsappAccountEntity({
      id: randomUUID(),
      props: {
        ...props,
        label: props.label.trim() || 'WhatsApp',
        status: 'pairing',
        phone: null,
        displayName: null,
        qr: null,
        qrExpiresAt: null,
        statusReason: null,
        disconnectedAt: null,
        answeringBotId: null,
        ownerPhone: null,
        ownerPendingPhone: null,
        ownerCodeHash: null,
        ownerCodeExpiresAt: null,
        ownerCodeAttempts: 0,
        ownerConfirmedAt: null,
        ownerMovedAt: null,
        ownerMovedToldAt: null,
      },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get hostId(): HostId {
    return this.props.hostId;
  }
  get label(): string {
    return this.props.label;
  }
  get status(): WhatsappAccountStatus {
    return this.props.status;
  }
  get phone(): string | null {
    return this.props.phone;
  }
  get displayName(): string | null {
    return this.props.displayName;
  }
  get qr(): string | null {
    return this.props.qr;
  }
  get qrExpiresAt(): Date | null {
    return this.props.qrExpiresAt;
  }
  /** Whether the pairing QR is there to scan: only while pairing, and only until it expires. */
  showsQrAt(now: Date): boolean {
    const { status, qr, qrExpiresAt } = this.props;
    return status === 'pairing' && qr !== null && (qrExpiresAt === null || qrExpiresAt > now);
  }
  get statusReason(): string | null {
    return this.props.statusReason;
  }
  get disconnectedAt(): Date | null {
    return this.props.disconnectedAt;
  }
  get isConnected(): boolean {
    return this.props.status === 'connected';
  }
  get answeringBotId(): BotId | null {
    return this.props.answeringBotId;
  }
  get ownerPhone(): string | null {
    return this.props.ownerPhone;
  }
  get ownerPendingPhone(): string | null {
    return this.props.ownerPendingPhone;
  }
  get ownerCodeHash(): string | null {
    return this.props.ownerCodeHash;
  }
  get ownerCodeExpiresAt(): Date | null {
    return this.props.ownerCodeExpiresAt;
  }
  get ownerCodeAttempts(): number {
    return this.props.ownerCodeAttempts;
  }
  get ownerConfirmedAt(): Date | null {
    return this.props.ownerConfirmedAt;
  }
  get ownerMovedAt(): Date | null {
    return this.props.ownerMovedAt;
  }
  get ownerMovedToldAt(): Date | null {
    return this.props.ownerMovedToldAt;
  }
  /** Whether the owner's number moved to another phone since they were last confirmed. */
  get isOwnerHeld(): boolean {
    return this.props.ownerPhone !== null && this.props.ownerMovedAt !== null;
  }

  /**
   * What the runner heard of numbers moving to another phone: the owner's,
   * later than they were last confirmed and than the move already kept,
   * holds them. Answers whether it changed anything.
   */
  ownerMoved(changes: readonly { phone: string; at: Date }[]): boolean {
    const owner = this.props.ownerPhone;
    if (!owner) return false;
    const confirmed = this.props.ownerConfirmedAt?.getTime() ?? 0;
    const kept = this.props.ownerMovedAt?.getTime() ?? 0;
    const latest = changes
      .filter((change) => sameWhatsappNumber(change.phone, owner))
      .reduce<Date | null>((last, change) => (!last || change.at > last ? change.at : last), null);
    if (!latest || latest.getTime() <= confirmed || latest.getTime() <= kept) return false;
    this.props.ownerMovedAt = latest;
    return true;
  }

  /** The owner said it is them, from Settings: their messages are answered again. */
  trustOwner(now: Date): void {
    this.props.ownerConfirmedAt = now;
    this.props.ownerMovedAt = null;
    this.props.ownerMovedToldAt = null;
    this.setUpdatedAt(now);
  }

  /** Whether the held owner is due the line saying so (once a day); marks it told when they are. */
  tellOwnerMoved(now: Date): boolean {
    if (!this.isOwnerHeld) return false;
    const told = this.props.ownerMovedToldAt;
    if (told && Time.fromDate(now).since(Time.fromDate(told)).compareTo(Duration.days(1)) < 0)
      return false;
    this.props.ownerMovedToldAt = now;
    return true;
  }

  /** Whether a report forgot the owner since it was loaded (`report`). */
  get ownerForgotten(): boolean {
    return this.forgotOwner;
  }

  /** Whether a sender is the owner this number confirmed. */
  isOwner(senderId: string): boolean {
    return this.props.ownerPhone !== null && sameWhatsappNumber(this.props.ownerPhone, senderId);
  }

  /** The Oppenheimer bot that answers here by default from now on; null for none. */
  answerAs(botId: BotId | null, now: Date): void {
    this.props.answeringBotId = botId;
    this.setUpdatedAt(now);
  }

  /**
   * The owner names their own number (`<digits>@s.whatsapp.net`): a new
   * six-digit code, which only this request sees, waits to be entered for
   * `WHATSAPP_OWNER_CODE_TTL_MS`, replacing any waiting one. The confirmed
   * owner stays until another number is confirmed. Null, changing nothing,
   * for what cannot be the owner's: not a phone number, or this number itself.
   */
  nameOwner(jid: string, now: Date): { code: string; expiresAt: Date } | null {
    if (!isWhatsappPhoneJid(jid) || jid === this.props.phone) return null;
    const code = generateWhatsappOwnerCode();
    const expiresAt = Time.fromDate(now)
      .add(Duration.milliseconds(WHATSAPP_OWNER_CODE_TTL_MS))
      .toDate();
    this.props.ownerPendingPhone = jid;
    this.props.ownerCodeHash = hashWhatsappOwnerCode(code);
    this.props.ownerCodeExpiresAt = expiresAt;
    this.props.ownerCodeAttempts = 0;
    this.setUpdatedAt(now);
    return { code, expiresAt };
  }

  /** The waiting code goes unsent (the send failed): nothing waits any more. */
  forgetOwnerCode(): void {
    this.props.ownerPendingPhone = null;
    this.props.ownerCodeHash = null;
    this.props.ownerCodeExpiresAt = null;
    this.props.ownerCodeAttempts = 0;
  }

  /**
   * A code entered in Settings: the waiting one, before it expires and
   * before `WHATSAPP_OWNER_CODE_ATTEMPTS` wrong tries, makes its number the
   * owner and is used up. A wrong one counts a try; once the tries are
   * spent the code is locked, the right one included, until a new one.
   */
  confirmOwner(code: string, now: Date): WhatsappOwnerConfirmation {
    const { ownerPendingPhone, ownerCodeHash, ownerCodeExpiresAt } = this.props;
    if (!ownerPendingPhone || !ownerCodeHash || !ownerCodeExpiresAt) return 'none';
    if (this.props.ownerCodeAttempts >= WHATSAPP_OWNER_CODE_ATTEMPTS) return 'locked';
    if (ownerCodeExpiresAt <= now) return 'expired';
    if (hashWhatsappOwnerCode(code) !== ownerCodeHash) {
      this.props.ownerCodeAttempts += 1;
      return 'wrong';
    }
    this.props.ownerPhone = ownerPendingPhone;
    this.props.ownerConfirmedAt = now;
    this.props.ownerMovedAt = null;
    this.props.ownerMovedToldAt = null;
    this.forgetOwnerCode();
    this.setUpdatedAt(now);
    return 'confirmed';
  }

  /** Pair again: a fresh QR is on its way from the host. The label stays. */
  repair(label: string | undefined, now: Date): void {
    if (label?.trim()) this.props.label = label.trim();
    this.props.status = 'pairing';
    this.props.qr = null;
    this.props.qrExpiresAt = null;
    this.props.statusReason = null;
    this.validate();
    this.setUpdatedAt(now);
  }

  /**
   * The host's report replaces what was known. A QR is kept only while
   * pairing; the number and its name are kept once learned, so a reconnect
   * that does not repeat them does not forget them.
   */
  report(report: WhatsappDeviceReport, now: Date): void {
    this.props.status = report.state;
    const pairing = report.state === 'pairing';
    this.props.qr = pairing ? (report.qr ?? null) : null;
    this.props.qrExpiresAt = pairing ? (report.qrExpiresAt ?? null) : null;
    // Another number paired on this account has never confirmed its owner:
    // the owner and any waiting code belong to the number they were named on.
    if (report.phone && this.props.phone && report.phone !== this.props.phone) {
      this.props.ownerPhone = null;
      this.props.ownerConfirmedAt = null;
      this.props.ownerMovedAt = null;
      this.props.ownerMovedToldAt = null;
      this.forgetOwnerCode();
      this.forgotOwner = true;
    }
    if (report.phone) this.props.phone = report.phone;
    if (report.name) this.props.displayName = report.name;
    this.props.statusReason = report.reason ?? null;
    this.trackLoss(now);
    this.setUpdatedAt(now);
  }

  /**
   * One loss from the first report of it until the number is linked again: a
   * host that repeats itself, or a code nobody scanned, is still the same one,
   * so what the owner did about it in the Inbox holds. A number never paired
   * has nothing to lose.
   */
  private trackLoss(now: Date): void {
    const { status, phone, disconnectedAt } = this.props;
    const lost = status === 'logged_out' || status === 'unlinked';
    const linked = status === 'connecting' || status === 'connected';
    if (lost && phone && !disconnectedAt) this.props.disconnectedAt = now;
    else if (linked && disconnectedAt) this.props.disconnectedAt = null;
    else return;
    this.addEvent(
      new WhatsappConnectionChangedDomainEvent({ aggregateId: this.id, userId: this.userId }),
    );
  }

  public validate(): void {
    const { label } = this.props;
    if (!label || label.length > WHATSAPP_LABEL_MAX) {
      throw new ArgumentInvalidException(`label must be 1 to ${WHATSAPP_LABEL_MAX} characters`);
    }
  }
}
