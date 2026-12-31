import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService, cacheKey } from '@oppenheimer/backend-cache';
import {
  AppError,
  Duration,
  fetchUpstream,
  type RefusalReader,
  secretBucket,
  UpstreamLimiter,
} from '@oppenheimer/backend-core';
import { parsedRecordOf, recordOf, textOf } from '@oppenheimer/shared/json';
import {
  SlackRateLimitedError,
  SlackTokenRefusedError,
  SlackUnavailableError,
} from '../application/slack-errors.factory';
import {
  SLACK_BOT_NAME_MAX,
  SLACK_TEAM_NAME_MAX,
  type SlackIdentity,
} from '../domain/slack-account.entity';
import { isSlackFileUrl, slackUserName } from '../domain/slack-inbound.policy';
import type {
  SlackAppAccess,
  SlackChannelInfo,
  SlackPosted,
  SlackWebApiPort,
} from './slack-web-api.port';

const TIMEOUT_MS = 15_000;
/** The largest method's answer read: a message, a person or a channel is a few kilobytes. */
const MAX_ANSWER_BYTES = 4 * 1024 * 1024;
/** A name looked up while Slack waits for its event's answer: short, or the id stands. */
const NAME_TIMEOUT_MS = 1_500;
/** How long a person's name is kept: a renamed person reads by their old name for up to a day. */
const NAME_TTL_SECONDS = Duration.days(1).toSeconds();
/** How long an app Slack refused `users.info` for (made before it asked for `users:read`) is not asked again. */
const UNSCOPED_TTL_SECONDS = Duration.hours(1).toSeconds();
/** A reaction the turn waits on before it runs: short, so a slow Slack holds a turn up little. */
const REACTION_TIMEOUT_MS = 3_000;
/** What `reactions.add` and `reactions.remove` answer when the message already is as asked. */
const REACTION_SETTLED = new Set(['already_reacted', 'no_reaction']);
/** The most characters read of a channel's name. */
const CHANNEL_NAME_MAX = 200;
/** A bot's answers come a few at a time; a burst past twenty waiting answers `SLACK_007`. */
const LIMITS = { maxInFlight: 8, maxQueued: 20, maxWaitMs: 5_000 };
/**
 * Below Slack's "about one message a second" for `chat.postMessage`, per app
 * and workspace, so a turn that writes as it goes never meets Slack's 429.
 */
const BUDGET = { units: 40, windowMs: 60_000 };

/**
 * What Slack answers when it refuses a call for its token (`SLACK_004`).
 * What it does to the app is its caller's (`slackTokenRefusal`): an answer
 * (`reply-on-slack`) marks the app revoked for any of them, a reaction the bot
 * chose (`react-on-slack`) for any but `missing_scope`. The working reaction, a
 * fixed line, a name, an image, a channel read and the urgent notice to an owner
 * (`notify-slack-owner`) change nothing on it.
 */
const REFUSED_TOKEN = new Set([
  'invalid_auth',
  'not_authed',
  'account_inactive',
  'token_revoked',
  'token_expired',
  'no_permission',
  'missing_scope',
  'team_access_not_granted',
]);

/**
 * Slack's Web API (`https://api.slack.com/methods`), as a bot's own app, on
 * its bot token.
 *
 * The rate-limit budget:
 *
 * - **What is counted.** Calls per method, per app and workspace: the bucket
 *   is `app:<team id>:<bot user id>`. `auth.test`, made once per connect
 *   before Slack has named the app, is bucketed by the token's digest
 *   (`secretBucket`) and spends no budget.
 * - **The windows.** `chat.postMessage` is "special": about one message a
 *   second per channel, with bursts allowed; `auth.test` and `users.info`
 *   are Tier 4 (100+ a minute), `reactions.add` and `reactions.remove`
 *   Tier 3 (50+). The limiter keeps forty calls a minute per app, whatever
 *   the method.
 * - **How it says stop.** `429` with `Retry-After` in seconds; the limiter
 *   pauses the bucket and answers `SLACK_007`. Every other refusal is
 *   `200` with `{ ok: false, error }`.
 * - **What one job costs.** A turn posts its answer, and as it goes one post
 *   per run of tool calls: a handful a turn, one turn at a time per bot. Its
 *   start puts a reaction on and its answer takes it off: two calls a turn.
 *   An owner's message looks up each person it mentions (at most ten) once
 *   a day, and none for an app refused `users:read`, which is not asked
 *   again for an hour. Each family counts in its own bucket
 *   (`<app bucket>:users`, `<app bucket>:reactions`), as Slack counts per
 *   method, so neither can spend the forty posts a minute an answer needs.
 *   An image the owner shares is one download from the file host, at most
 *   four a message, in `<app bucket>:files`. A routine watching channels
 *   reads each one once when it is saved and once when a run it fired
 *   starts (`conversations.info`, Tier 3), in `<app bucket>:conversations`.
 */
@Injectable()
export class SlackWebApiGateway implements SlackWebApiPort {
  private readonly limiter: UpstreamLimiter;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly cache?: CacheService,
  ) {
    this.limiter = new UpstreamLimiter('Slack', SlackRateLimitedError, cache, {
      ...LIMITS,
      budget: BUDGET,
    });
  }

  async identify(botToken: string): Promise<SlackIdentity> {
    const body = await this.call(
      { botToken, bucket: secretBucket('token', botToken) },
      'auth.test',
      {},
      0,
    );
    const teamId = textOf(body.team_id);
    const botUserId = textOf(body.user_id);
    if (!teamId || !botUserId || !textOf(body.bot_id)) {
      throw new SlackTokenRefusedError({
        detail: 'That token is not a bot token: use the Bot User OAuth Token (xoxb-…).',
      });
    }
    return {
      teamId,
      teamName: (textOf(body.team) ?? teamId).slice(0, SLACK_TEAM_NAME_MAX),
      botUserId,
      botName: (textOf(body.user) ?? botUserId).slice(0, SLACK_BOT_NAME_MAX),
    };
  }

  async post(
    access: SlackAppAccess,
    message: { channel: string; text: string; threadTs: string | null },
  ): Promise<SlackPosted> {
    const body = await this.call(access, 'chat.postMessage', {
      channel: message.channel,
      text: message.text,
      ...(message.threadTs ? { thread_ts: message.threadTs } : {}),
      // Links stay links; a bot's answer unfurling a preview of each is noise in a thread.
      unfurl_links: false,
      unfurl_media: false,
    });
    return { channel: textOf(body.channel) ?? message.channel, ts: textOf(body.ts) ?? '' };
  }

  // allow(raw-id): Slack’s id of a person.
  async userName(access: SlackAppAccess, userId: string): Promise<string | null> {
    const unscoped = cacheKey<boolean>('slack:unscoped-names', access.bucket);
    if (await this.cache?.get(unscoped)) return null;
    const load = async () => (await this.lookUpName(access, userId)) ?? '';
    try {
      const name = this.cache
        ? await this.cache.getOrSet(
            cacheKey<string>('slack:name', access.bucket, userId),
            NAME_TTL_SECONDS,
            load,
          )
        : await load();
      return name || null;
    } catch (error) {
      if (error instanceof AppError && error.extensions.upstreamCode === 'missing_scope') {
        await this.cache?.set(unscoped, true, UNSCOPED_TTL_SECONDS);
      }
      throw error;
    }
  }

  // allow(raw-id): Slack’s id of a person.
  private async lookUpName(access: SlackAppAccess, userId: string): Promise<string | null> {
    const users = { ...access, bucket: `${access.bucket}:users` };
    const body = await this.call(users, 'users.info', { user: userId }, 1, NAME_TIMEOUT_MS);
    return slackUserName(body.user);
  }

  async react(
    access: SlackAppAccess,
    message: { channel: string; ts: string; name: string },
    on: boolean,
  ): Promise<void> {
    const payload = { channel: message.channel, timestamp: message.ts, name: message.name };
    const reactions = { ...access, bucket: `${access.bucket}:reactions` };
    await this.call(
      reactions,
      on ? 'reactions.add' : 'reactions.remove',
      payload,
      1,
      REACTION_TIMEOUT_MS,
    ).catch((error: unknown) => {
      const code = error instanceof AppError ? error.extensions.upstreamCode : undefined;
      if (typeof code !== 'string' || !REACTION_SETTLED.has(code)) throw error;
    });
  }

  async download(access: SlackAppAccess, url: string, maxBytes: number): Promise<Buffer> {
    if (!isSlackFileUrl(url)) {
      throw new SlackUnavailableError({ detail: 'Not a file on Slack’s file host' });
    }
    const files = `${access.bucket}:files`;
    try {
      const { response, errorBody } = await this.limiter.exchange(
        files,
        () =>
          fetchUpstream(
            url,
            {
              headers: { Authorization: `Bearer ${access.botToken}` },
              // A redirect would take the token, or a sign-in page, somewhere else.
              redirect: 'error',
            },
            { timeoutMs: TIMEOUT_MS, maxBytes },
          ),
        readRefusal,
      );
      if (errorBody !== null) {
        throw new SlackUnavailableError({
          detail: `Slack answered a file with ${response.status}`,
        });
      }
      if (response.tooLarge) {
        throw new SlackUnavailableError({
          detail: `The file is over ${maxBytes} bytes`,
        });
      }
      return response.bytes();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new SlackUnavailableError({
        detail: 'Slack did not hand over a file',
        cause: error,
      });
    }
  }

  async channel(access: SlackAppAccess, channelId: string): Promise<SlackChannelInfo | null> {
    const conversations = { ...access, bucket: `${access.bucket}:conversations` };
    // A read method: Slack takes its arguments form-encoded, not as JSON.
    const body = await this.call(
      conversations,
      'conversations.info',
      { channel: channelId },
      1,
      TIMEOUT_MS,
      'form',
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.extensions.upstreamCode === 'channel_not_found') {
        return null;
      }
      throw error;
    });
    if (!body) return null;
    const channel = recordOf(body.channel);
    const id = textOf(channel.id);
    if (!id) return null;
    return {
      id,
      name: textOf(channel.name)?.slice(0, CHANNEL_NAME_MAX) ?? null,
      isMember: channel.is_member === true,
      isArchived: channel.is_archived === true,
      isChannel: channel.is_im !== true && channel.is_mpim !== true,
    };
  }

  private async call(
    access: SlackAppAccess,
    method: string,
    payload: Record<string, unknown>,
    cost = 1,
    timeoutMs = TIMEOUT_MS,
    encoding: 'json' | 'form' = 'json',
  ): Promise<Record<string, unknown>> {
    const url = `${this.configService.getOrThrow<string>('slack.apiUrl')}/${method}`;
    const form = encoding === 'form';
    let text: string;
    try {
      const { response, errorBody } = await this.limiter.exchange(
        access.bucket,
        () =>
          fetchUpstream(
            url,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${access.botToken}`,
                'Content-Type': form
                  ? 'application/x-www-form-urlencoded'
                  : 'application/json; charset=utf-8',
              },
              body: form ? formOf(payload) : JSON.stringify(payload),
            },
            { timeoutMs, maxBytes: MAX_ANSWER_BYTES },
          ),
        readRefusal,
        cost,
      );
      if (errorBody !== null) {
        throw new SlackUnavailableError({
          detail: `Slack answered ${method} with ${response.status}`,
        });
      }
      text = await response.text();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new SlackUnavailableError({
        detail: `Slack did not answer ${method}`,
        cause: error,
      });
    }
    const body = parsedRecordOf(text);
    if (body.ok === true) return body;
    const error = errorCodeOf(body.error);
    if (REFUSED_TOKEN.has(error)) {
      throw new SlackTokenRefusedError({
        detail: `Slack refused the bot token: ${error}`,
        extensions: { upstreamCode: error },
      });
    }
    throw new SlackUnavailableError({
      detail: `Slack refused ${method}: ${error}`,
      extensions: { upstreamCode: error },
    });
  }
}

/** A `429` and its `Retry-After` are read by the limiter; a body's `ratelimited` error is the same refusal. */
const readRefusal: RefusalReader = (body) => ({
  limited: /"error"\s*:\s*"ratelimited"/.test(body),
});

function formOf(payload: Record<string, unknown>): string {
  return new URLSearchParams(
    Object.entries(payload).map(([key, value]): [string, string] => [key, String(value)]),
  ).toString();
}

/** Slack's error code; anything not shaped like one is text, which no answer repeats. */
function errorCodeOf(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_]{1,64}$/.test(value) ? value : 'unknown_error';
}
