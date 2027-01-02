import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  type BotId,
  type OrganizationId,
  SLACK_OWNER_LINK_TTL_MINUTES,
  type SlackAccountStatus,
  type UserId,
} from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { SlackAccessLostDomainEvent } from './events/slack-access-lost.domain-event';
import { SlackOwnerWroteDomainEvent } from './events/slack-owner-wrote.domain-event';
import type { SlackInboundAction } from './slack-inbound.policy';
import { slackChatIdOf } from './slack-text.policy';

export interface SlackAccountProps {
  organizationId: OrganizationId;
  /** Who connected it: the bot's maker, the only person it answers. */
  userId: UserId;
  /** The Oppenheimer bot this Slack app is. One app per bot. */
  botId: BotId;
  status: SlackAccountStatus;
  /** Why it is revoked, in Slack's words. */
  statusReason: string | null;
  /** The Slack workspace the app is installed in. */
  teamId: string;
  teamName: string;
  /** The app's bot user: who a mention names, and whose messages are the app's own. */
  botUserId: string;
  botName: string;
  /** The bot token and signing secret, sealed under `SLACK_TOKEN_KEY`. */
  sealedBotToken: Buffer;
  sealedSigningSecret: Buffer;
  /** The token's last characters, to tell two apart. */
  tokenHint: string;
  /** The owner's Slack user id, recorded by the one-time `link` code; null until then. */
  ownerSlackUserId: string | null;
  /** The SHA-256 of the open code, and when it stops working; null when none is open. */
  ownerLinkCodeHash: string | null;
  ownerLinkExpiresAt: Date | null;
}

/** What Slack said about a bot token (`auth.test`). */
export interface SlackIdentity {
  teamId: string;
  teamName: string;
  botUserId: string;
  botName: string;
}

/** The most characters kept of a Slack workspace's name. */
export const SLACK_TEAM_NAME_MAX = 200;

/** The most characters kept of the app's name in its workspace. */
export const SLACK_BOT_NAME_MAX = 200;

/** The most characters kept of why an app is revoked. */
export const SLACK_STATUS_REASON_MAX = 200;

/** How long a `link` code records the owner. */
export const SLACK_OWNER_LINK_TTL_MS = Duration.minutes(
  SLACK_OWNER_LINK_TTL_MINUTES,
).toMilliseconds();

/** A `link` code as stored: never the code itself. */
// allow(repeated-function): the stored hashes are of Slack's codes alone, and a change of them here leaves Telegram's as they are.
export function hashSlackOwnerCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/**
 * A bot's own Slack app, installed in one Slack workspace: its sealed bot
 * token and signing secret, who it is in Slack, and the one Slack user it
 * answers, its owner.
 */
export class SlackAccountEntity extends AggregateRoot<SlackAccountProps> {
  static create(create: CreateEntityProps<SlackAccountProps>): SlackAccountEntity {
    return new SlackAccountEntity(create);
  }

  /** A bot's Slack app, its token checked by Slack: connected, and its owner not met yet. */
  static connect(props: {
    organizationId: OrganizationId;
    userId: UserId;
    botId: BotId;
    identity: SlackIdentity;
    sealedBotToken: Buffer;
    sealedSigningSecret: Buffer;
    tokenHint: string;
  }): SlackAccountEntity {
    const { identity, ...rest } = props;
    return new SlackAccountEntity({
      id: randomUUID(),
      props: {
        ...rest,
        ...identity,
        status: 'connected',
        statusReason: null,
        ownerSlackUserId: null,
        ownerLinkCodeHash: null,
        ownerLinkExpiresAt: null,
      },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get botId(): BotId {
    return this.props.botId;
  }
  get status(): SlackAccountStatus {
    return this.props.status;
  }
  get statusReason(): string | null {
    return this.props.statusReason;
  }
  get teamId(): string {
    return this.props.teamId;
  }
  get teamName(): string {
    return this.props.teamName;
  }
  get botUserId(): string {
    return this.props.botUserId;
  }
  get botName(): string {
    return this.props.botName;
  }
  get sealedBotToken(): Buffer {
    return this.props.sealedBotToken;
  }
  get sealedSigningSecret(): Buffer {
    return this.props.sealedSigningSecret;
  }
  get tokenHint(): string {
    return this.props.tokenHint;
  }
  get ownerSlackUserId(): string | null {
    return this.props.ownerSlackUserId;
  }
  get ownerLinkCodeHash(): string | null {
    return this.props.ownerLinkCodeHash;
  }
  get ownerLinkExpiresAt(): Date | null {
    return this.props.ownerLinkExpiresAt;
  }
  get isConnected(): boolean {
    return this.props.status === 'connected';
  }

  /**
   * New credentials for the same bot. Another Slack app, or the same app in
   * another workspace, has never met the owner: they send a `link` code again.
   */
  replaceCredentials(
    next: {
      identity: SlackIdentity;
      sealedBotToken: Buffer;
      sealedSigningSecret: Buffer;
      tokenHint: string;
    },
    now: Date,
  ): void {
    const sameApp =
      next.identity.teamId === this.props.teamId &&
      next.identity.botUserId === this.props.botUserId;
    Object.assign(this.props, next.identity, {
      sealedBotToken: next.sealedBotToken,
      sealedSigningSecret: next.sealedSigningSecret,
      tokenHint: next.tokenHint,
      status: 'connected',
      statusReason: null,
    });
    if (!sameApp) this.props.ownerSlackUserId = null;
    this.setUpdatedAt(now);
  }

  /**
   * Slack refused the token on a call: it reads `revoked` until connected
   * again, and the first refusal says every channel it watched is lost.
   */
  revoke(reason: string, now: Date): void {
    if (this.props.status === 'connected') this.lose('revoked', null);
    this.props.status = 'revoked';
    this.props.statusReason = reason.slice(0, SLACK_STATUS_REASON_MAX);
    this.setUpdatedAt(now);
  }

  /** The person disconnects it: every channel it watched is lost with it. */
  remove(): void {
    this.lose('removed', null);
  }

  /** Slack says the app was taken out of `channel`. */
  leftChannel(channel: string): void {
    this.lose('left_channel', channel);
  }

  private lose(cause: SlackAccessLostDomainEvent['cause'], channel: string | null): void {
    this.addEvent(
      new SlackAccessLostDomainEvent({
        aggregateId: this.id,
        reason: `bot ${this.props.botId}'s Slack app lost access (${cause})`,
        organizationId: this.props.organizationId,
        botId: this.props.botId,
        cause,
        channel,
      }),
    );
  }

  /** Whether a Slack user is the owner this app recorded. */
  isOwner(slackUserId: string): boolean {
    return this.props.ownerSlackUserId !== null && this.props.ownerSlackUserId === slackUserId;
  }

  /**
   * A new one-time code: only this request sees it; it replaces any open one
   * and records the owner when they send it within `SLACK_OWNER_LINK_TTL_MS`.
   */
  openOwnerLink(now: Date): { code: string; expiresAt: Date } {
    const code = randomBytes(9).toString('base64url');
    const expiresAt = Time.fromDate(now)
      .add(Duration.milliseconds(SLACK_OWNER_LINK_TTL_MS))
      .toDate();
    this.props.ownerLinkCodeHash = hashSlackOwnerCode(code);
    this.props.ownerLinkExpiresAt = expiresAt;
    this.setUpdatedAt(now);
    return { code, expiresAt };
  }

  /**
   * `link <code>` from a Slack user: when the code is the open one's and has
   * not expired, that user becomes the owner and the code is used up.
   * Anything else changes nothing.
   */
  claimOwner(code: string, slackUserId: string, now: Date): boolean {
    const { ownerLinkCodeHash, ownerLinkExpiresAt } = this.props;
    if (!ownerLinkCodeHash || !ownerLinkExpiresAt || ownerLinkExpiresAt <= now) return false;
    if (hashSlackOwnerCode(code) !== ownerLinkCodeHash) return false;
    this.props.ownerSlackUserId = slackUserId;
    this.props.ownerLinkCodeHash = null;
    this.props.ownerLinkExpiresAt = null;
    this.setUpdatedAt(now);
    return true;
  }

  /** The owner's message as the event that wakes the bot; `position` is its place in the channel. */
  ownerWrote(
    asked: Extract<SlackInboundAction, { kind: 'owner' }>,
    position: string,
    correlationId: string | undefined,
  ): SlackOwnerWroteDomainEvent {
    return new SlackOwnerWroteDomainEvent({
      aggregateId: this.id,
      reason: `the owner of bot ${this.props.botId}'s Slack app asked it (${asked.command})`,
      metadata: { correlationId },
      organizationId: this.props.organizationId,
      userId: this.props.userId,
      botId: this.props.botId,
      channel: asked.channel,
      chatId: slackChatIdOf(asked.channel, asked.threadTs),
      ts: asked.ts,
      position,
      command: asked.command,
      text: asked.command === 'stop' ? '' : asked.text,
      images: asked.images,
      skippedFiles: asked.skippedFiles,
    });
  }

  /** An app is always someone in a workspace: Slack named both when its token was checked. */
  public validate(): void {
    if (!this.props.teamId || !this.props.botUserId) {
      throw new ArgumentInvalidException('A Slack app needs its workspace and its bot user');
    }
  }
}
