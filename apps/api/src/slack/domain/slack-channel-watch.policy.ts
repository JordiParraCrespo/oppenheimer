import { SLACK_CHANNEL_ID_PATTERN } from '@oppenheimer/shared';
import { type SlackEvent, type SlackInboundAccount, slackPlainText } from './slack-inbound.policy';

/**
 * A routine watching Slack channels: which of the app's events are a new
 * message in a channel (`slackWatchedMessage`), and whether the app can read a
 * channel it is asked to watch (`slackChannelAccess`). Pure.
 *
 * A watched message is data, never an ask: it does not reach the bot as a
 * chat, only as a routine's run, inside the untrusted-data envelope.
 */

/**
 * Whether the app can read a channel a routine watches, and when not, why:
 * - `readable`: connected, a public or private channel, not archived, the app in it;
 * - `no_app`: the bot has no Slack app connected;
 * - `revoked`: its token was refused (revoked, uninstalled);
 * - `missing_scope`: an app made before the manifest asked to read channels;
 * - `not_found`: Slack has no channel by that id for the app;
 * - `not_a_channel`: a DM or a group DM, which a routine never watches;
 * - `archived`: nobody can write in it;
 * - `not_in_channel`: the app is not a member, so Slack sends it nothing from there.
 */
export const SLACK_CHANNEL_ACCESS = [
  'readable',
  'no_app',
  'revoked',
  'missing_scope',
  'not_found',
  'not_a_channel',
  'archived',
  'not_in_channel',
] as const;
export type SlackChannelAccess = (typeof SLACK_CHANNEL_ACCESS)[number];

/** One channel as a check of it found it. */
export interface SlackChannelCheck {
  channel: string;
  /** Its name without the `#`, when Slack said. */
  name: string | null;
  access: SlackChannelAccess;
}

/** What a check of a bot's channels found: its app, and each channel. */
export interface SlackChannelsCheck {
  /** The bot's Slack app, or null when it has none in the workspace. */
  accountId: string | null;
  channels: SlackChannelCheck[];
}

/** A channel's access from what `conversations.info` said of it; null is no such channel. */
export function slackChannelAccess(
  info: { isMember: boolean; isArchived: boolean; isChannel: boolean } | null,
): SlackChannelAccess {
  if (!info) return 'not_found';
  if (!info.isChannel) return 'not_a_channel';
  if (info.isArchived) return 'archived';
  return info.isMember ? 'readable' : 'not_in_channel';
}

/** The words a refused channel is explained by: what is wrong and what fixes it. */
export const SLACK_CHANNEL_ACCESS_TEXT: Readonly<
  Record<Exclude<SlackChannelAccess, 'readable'>, string>
> = {
  no_app: 'the bot has no Slack app connected: connect one in its Slack settings',
  revoked: 'Slack refused the app’s token: reconnect it in the bot’s Slack settings',
  missing_scope:
    'the app cannot read channels yet: reinstall it from the manifest in the bot’s Slack settings',
  not_found: 'the app cannot see a channel with that id',
  not_a_channel: 'that is a direct message, which a routine never watches',
  archived: 'the channel is archived',
  not_in_channel: 'the app is not in the channel: add it there (/invite @the-app)',
};

/** One new message in a channel, the facts a routine's run reads. */
export interface SlackWatchedMessage {
  channel: string;
  ts: string;
  /** The Slack user, or for an integration's post its bot id, who wrote it. */
  author: string;
  /** The thread it replies in; null for a message at the top of the channel. */
  threadTs: string | null;
  /** Its words as plain text: untrusted, whoever is in the channel wrote them. */
  text: string;
  files: number;
}

/**
 * Message subtypes that are still someone writing in the channel: a shared
 * file, a reply also sent to the channel, an integration's post. Any other is
 * not: an edit (`message_changed`), a deletion (`message_deleted`), a join, a
 * topic change.
 */
const WRITTEN_SUBTYPES = new Set(['file_share', 'thread_broadcast', 'bot_message']);

/** A Slack user's or bot's id, as the author filter compares it: never free text. */
const SLACK_AUTHOR_ID = /^[A-Z0-9]{2,32}$/;

/** Half of a surrogate pair with no other half beside it. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Text Postgres stores: NUL, which `jsonb` refuses, and a lone surrogate (half
 * an emoji), which it refuses too, become the replacement character, so a
 * message that carries one is kept rather than failing every retry Slack sends.
 */
export function storableText(text: string): string {
  return text.replaceAll('\u0000', '\uFFFD').replace(LONE_SURROGATE, '\uFFFD');
}

/** The channel types a watch reads: a public channel and a private one, never a DM or a group DM. */
const WATCHED_CHANNEL_TYPES = new Set(['channel', 'group']);

/**
 * The new message an event is, for a routine watching its channel; null for
 * anything else. Left out: a DM and a group DM, an edit, a deletion and any
 * other subtype that is not someone writing, a reaction (not a `message`), the
 * app's own message (so a routine cannot wake itself), and a message that
 * mentions the app, which is a mention for its chat to answer, not a message to
 * watch. Another bot's or an integration's message is kept: a channel of
 * alerts is what a watch is for.
 */
export function slackWatchedMessage(
  account: SlackInboundAccount,
  event: SlackEvent & { bot_profile?: { user_id?: string } },
): SlackWatchedMessage | null {
  if (event.type !== 'message' || !WATCHED_CHANNEL_TYPES.has(event.channel_type ?? '')) return null;
  if (event.subtype && !WRITTEN_SUBTYPES.has(event.subtype)) return null;
  const { channel, ts } = event;
  if (!channel || !ts || !SLACK_CHANNEL_ID_PATTERN.test(channel)) return null;
  const author = event.user ?? event.bot_id;
  if (!author || !SLACK_AUTHOR_ID.test(author)) return null;
  if (event.user === account.botUserId || event.bot_profile?.user_id === account.botUserId) {
    return null;
  }
  const raw = event.text ?? '';
  if (raw.includes(`<@${account.botUserId}>`)) return null;
  const files = event.files?.length ?? 0;
  const text = storableText(slackPlainText(raw, account.botUserId));
  if (!text && files === 0) return null;
  return {
    channel,
    ts,
    author,
    threadTs: event.thread_ts && event.thread_ts !== ts ? event.thread_ts : null,
    text,
    files,
  };
}

/**
 * The events that end the app's reading of one channel: taken out of it
 * (`channel_left`, `group_left`), or the channel archived or deleted.
 */
const CHANNEL_LOST = new Set([
  'channel_left',
  'group_left',
  'channel_archive',
  'group_archive',
  'channel_deleted',
  'group_deleted',
]);

/**
 * The channel the app can no longer read, when an event says so: taken out
 * of it, or the channel archived or deleted. Null for any other event.
 */
export function slackChannelLeft(event: { type: string; channel?: unknown }): string | null {
  if (!CHANNEL_LOST.has(event.type)) return null;
  const { channel } = event;
  return typeof channel === 'string' && SLACK_CHANNEL_ID_PATTERN.test(channel) ? channel : null;
}

/**
 * Whether an event says the app itself is gone from the workspace: uninstalled
 * (`app_uninstalled`), or its bot token revoked (`tokens_revoked` naming its
 * bot user). Slack sends nothing more after either, so this is the one
 * moment a routine watching its channels can be told.
 */
export function slackAppGone(
  account: { botUserId: string },
  event: { type: string; tokens?: unknown },
): boolean {
  if (event.type === 'app_uninstalled') return true;
  if (event.type !== 'tokens_revoked') return false;
  const tokens = event.tokens !== null && typeof event.tokens === 'object' ? event.tokens : {};
  const bot = (tokens as { bot?: unknown }).bot;
  return Array.isArray(bot) && bot.includes(account.botUserId);
}
