import { z } from 'zod';
import { listPageSchema } from './pagination.schema.js';
import { absoluteUrlSchema, uuidSchema } from './scalars.js';

/**
 * Slack: a Slack app of the bot's own, so it has its own name and face in
 * Slack. The person creates it from the manifest the console gives them,
 * installs it to their Slack workspace, and pastes its bot token and signing
 * secret; Slack then sends the app's events to the API, and the bot answers in
 * the thread it was asked in.
 */

/** A bot token, as Slack's install page shows it. */
export const SLACK_BOT_TOKEN_PATTERN = /^xoxb-[A-Za-z0-9-]{20,250}$/;

/** A signing secret, as the app's Basic Information page shows it. */
export const SLACK_SIGNING_SECRET_PATTERN = /^[a-f0-9]{32}$/;

/** How a connected app stands: answering, or its token refused by Slack (revoked, uninstalled). */
export const SLACK_ACCOUNT_STATUSES = ['connected', 'revoked'] as const;
export type SlackAccountStatus = (typeof SLACK_ACCOUNT_STATUSES)[number];

/** `GET /slack/accounts/page`: your bots' apps, or only `botId`'s. */
export const listSlackAccountsPageQuerySchema = listPageSchema.extend({
  botId: uuidSchema.optional(),
});

export type ListSlackAccountsPageQueryDto = z.infer<typeof listSlackAccountsPageQuerySchema>;

/**
 * The bot scopes the manifest asks for: read a mention or a DM, answer in its
 * thread, mark the message it is working on (`reactions:write`), read the
 * people a message mentions by name (`users:read`) and the images it shares
 * (`files:read`), and read the channels it is in, for a routine that watches
 * one (`channels:history`, `groups:history`, `channels:read`, `groups:read`).
 * An app made before the later ones works without them: no reaction,
 * mentions read as ids, images not seen (the bot is told so), and no channel
 * it can be asked to watch until it is reinstalled from the new manifest.
 */
export const SLACK_BOT_SCOPES = [
  'app_mentions:read',
  'channels:history',
  'channels:read',
  'chat:write',
  'files:read',
  'groups:history',
  'groups:read',
  'im:history',
  'im:read',
  'im:write',
  'reactions:write',
  'users:read',
] as const;

/**
 * The events the app subscribes to: a mention in a channel, a message in its
 * DM, and a message in a public or private channel it is in, which only a
 * routine watching that channel reads; and what ends its reading of one
 * (taken out, archived, deleted) or of all (uninstalled, token revoked),
 * which pauses the routines watching them.
 */
export const SLACK_BOT_EVENTS = [
  'app_mention',
  'app_uninstalled',
  'channel_archive',
  'channel_deleted',
  'channel_left',
  'group_archive',
  'group_deleted',
  'group_left',
  'message.channels',
  'message.groups',
  'message.im',
  'tokens_revoked',
] as const;

/** A Slack channel's id: a public or private channel (`C…`, an older private one `G…`), never a DM (`D…`). */
export const SLACK_CHANNEL_ID_PATTERN = /^[CG][A-Z0-9]{2,20}$/;

/** A Slack user's id (`U…`, or `W…` in an Enterprise Grid org). */
export const SLACK_USER_ID_PATTERN = /^[UW][A-Z0-9]{2,20}$/;

/** Slack's longest app name; the manifest cuts the bot's name to it. */
export const SLACK_APP_NAME_MAX = 35;

/**
 * `POST /slack/accounts`: connect the bot's Slack app with its bot token and
 * signing secret, or hand the app already connected new ones.
 */
export const connectSlackSchema = z.object({
  botId: uuidSchema,
  botToken: z.string().trim().max(260).regex(SLACK_BOT_TOKEN_PATTERN),
  signingSecret: z.string().trim().toLowerCase().regex(SLACK_SIGNING_SECRET_PATTERN),
});

export type ConnectSlackDto = z.infer<typeof connectSlackSchema>;

/** A bot's connected Slack app, as its settings show it. Never its token or secret. */
export const slackAccountSchema = z.object({
  id: uuidSchema,
  /** The Oppenheimer bot the app is. */
  botId: uuidSchema,
  status: z.enum(SLACK_ACCOUNT_STATUSES),
  statusReason: z.string().nullable(),
  /** The Slack workspace it is installed in. */
  teamId: z.string(),
  teamName: z.string(),
  /** The app's bot user, as Slack names it (`@juno`). */
  botUserId: z.string(),
  botName: z.string(),
  /** The last characters of the bot token, to tell two apart. */
  tokenHint: z.string(),
  /** Whether the owner's Slack user is recorded, by the one-time `link` code. */
  ownerLinked: z.boolean(),
  linkedAt: z.string(),
});

export type SlackAccount = z.infer<typeof slackAccountSchema>;

/**
 * `POST /slack/accounts/:id/owner-link`: a one-time code; whoever sends
 * `link <code>` to the app in a direct message within ten minutes is recorded
 * as its owner, the only person the bot answers in Slack.
 */
export const slackOwnerLinkSchema = z.object({
  /** What to send the app, the code included. */
  message: z.string(),
  /** Opens the app's direct messages in Slack. */
  url: absoluteUrlSchema,
  expiresAt: z.string(),
});

export type SlackOwnerLink = z.infer<typeof slackOwnerLinkSchema>;

/**
 * `GET /slack/bots/:botId/app`: what creating the bot's Slack app takes: the
 * address its events go to, and the link that opens Slack's "Create an app"
 * with the manifest filled in.
 */
export const slackAppSetupSchema = z.object({
  eventsUrl: absoluteUrlSchema,
  createUrl: absoluteUrlSchema,
  manifest: z.string(),
});

export type SlackAppSetup = z.infer<typeof slackAppSetupSchema>;

/** The manifest of a bot's Slack app: its name, the scopes and events it needs, where events go. */
export function slackAppManifest(bot: {
  name: string;
  description: string;
  eventsUrl: string;
}): Record<string, unknown> {
  const name = bot.name.trim().slice(0, SLACK_APP_NAME_MAX) || 'Bot';
  return {
    display_information: {
      name,
      description: bot.description.trim().slice(0, 140) || `${name}, from Oppenheimer`,
    },
    features: {
      app_home: { messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: name, always_online: true },
    },
    oauth_config: { scopes: { bot: [...SLACK_BOT_SCOPES] } },
    settings: {
      event_subscriptions: { request_url: bot.eventsUrl, bot_events: [...SLACK_BOT_EVENTS] },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
      token_rotation_enabled: false,
    },
  };
}
