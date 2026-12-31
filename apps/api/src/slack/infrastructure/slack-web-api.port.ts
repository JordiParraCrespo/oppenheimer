import type { SlackIdentity } from '../domain/slack-account.entity';

/** Which app a call is made as: its token, and the bucket Slack counts it against. */
export interface SlackAppAccess {
  botToken: string;
  /** `app:<team id>:<bot user id>`: Slack counts calls per app and workspace. */
  bucket: string;
}

/** A Slack message sent: the channel and its timestamp there. */
export interface SlackPosted {
  channel: string;
  ts: string;
}

/** A channel as `conversations.info` describes it to the app, the fields a watch reads. */
export interface SlackChannelInfo {
  id: string;
  /** Its name without the `#`; null when Slack gives none. */
  name: string | null;
  /** Whether the app's bot user is in it: Slack sends a channel's messages only to its members. */
  isMember: boolean;
  isArchived: boolean;
  /** A public or private channel, never a DM or a group DM. */
  isChannel: boolean;
}

/** Slack's Web API, the calls the app makes. */
export interface SlackWebApiPort {
  /** Who a bot token is (`auth.test`); `SLACK_004` for a token Slack refuses. */
  identify(botToken: string): Promise<SlackIdentity>;
  /**
   * Posts plain text in a channel, in a thread when `threadTs` is given
   * (`chat.postMessage`). `SLACK_004` when Slack refuses the token.
   */
  post(
    access: SlackAppAccess,
    message: { channel: string; text: string; threadTs: string | null },
  ): Promise<SlackPosted>;
  /**
   * A person's name as their workspace shows it (`users.info`): their display
   * name, else their full name, else their handle; null when Slack has none.
   * Needs `users:read`; throws as `post` does.
   */
  // allow(raw-id): Slack’s id of a person.
  userName(access: SlackAppAccess, userId: string): Promise<string | null>;
  /**
   * Puts the app's reaction `name` on a message (`reactions.add`), or takes it
   * off (`reactions.remove`). One already there, or already gone, is no
   * error. Needs `reactions:write`; throws as `post` does.
   */
  react(
    access: SlackAppAccess,
    message: { channel: string; ts: string; name: string },
    on: boolean,
  ): Promise<void>;
  /**
   * A file the app can see, fetched with its token from Slack's file host
   * (`SLACK_FILE_HOST`; any other address is refused before a request is
   * made), its bytes at most `maxBytes`. Needs `files:read`. Throws
   * `SLACK_006` for a file it could not fetch, as `post` does otherwise.
   */
  download(access: SlackAppAccess, url: string, maxBytes: number): Promise<Buffer>;
  /**
   * A channel the app can see (`conversations.info`), or null when Slack has
   * none by that id for it. Needs `channels:read` (and `groups:read` for a
   * private one): without it this throws `SLACK_004` with the upstream code
   * `missing_scope`, as it throws for a refused token.
   */
  channel(access: SlackAppAccess, channelId: string): Promise<SlackChannelInfo | null>;
}
