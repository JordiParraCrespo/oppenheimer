import { slackSubjectRef } from '@oppenheimer/shared/automations';
import type {
  ExternalEvent,
  InboundDelivery,
} from '../../inbound-events/domain/external-event.types';
import { EXTERNAL_CONTEXT_BODY_MAX } from '../../inbound-events/domain/external-event.types';
import type { SlackWatchedMessage } from '../domain/slack-channel-watch.policy';
import { slackTsPosition } from '../domain/slack-inbound.policy';

/** The hub's event name for a message in a watched channel. */
export const SLACK_DELIVERY_EVENT = 'channel_message';

/**
 * What the events endpoint hands the hub for one watched message, once its
 * signature is checked: the app it came to and the message, never Slack's
 * whole callback (its `authorizations`, its other fields).
 */
export interface SlackDeliveryPayload {
  organizationId: string;
  accountId: string;
  teamId: string;
  message: SlackWatchedMessage;
}

/** One watched message as the endpoint hands it to the hub. */
export function toSlackDelivery(
  account: { id: string; organizationId: string; teamId: string },
  message: SlackWatchedMessage,
): SlackDeliveryPayload {
  return {
    organizationId: account.organizationId,
    accountId: account.id,
    teamId: account.teamId,
    message,
  };
}

/**
 * A delivery as the catalog's one Slack event, `channel_message`: unique per
 * app, channel and message timestamp, so a retry Slack sends under another
 * event id is still one event. The attributes are ids and a flag, which the
 * author filter and the thread rule read; the words are whoever wrote them,
 * so they are only the untrusted context, cut on code points. Pure.
 */
export function normalizeSlackDelivery(delivery: InboundDelivery): ExternalEvent[] {
  const payload = deliveryOf(delivery.payload);
  if (!payload) return [];
  const { accountId, message } = payload;
  const position = slackTsPosition(message.ts);
  if (!position) return [];
  return [
    {
      source: 'slack',
      type: 'channel_message',
      externalId: `${accountId}:${message.channel}:${message.ts}`,
      subject: {
        kind: 'slack_channel',
        ref: slackSubjectRef(accountId, message.channel),
        name: message.channel,
      },
      actor: { login: message.author, isOwnApp: false },
      attributes: {
        author: message.author,
        channel: message.channel,
        threadReply: message.threadTs !== null,
      },
      context: {
        ref: message.ts,
        body: Array.from(message.text).slice(0, EXTERNAL_CONTEXT_BODY_MAX).join(''),
        channel: message.channel,
        author: message.author,
        ...(message.threadTs ? { threadTs: message.threadTs } : {}),
        ...(message.files > 0 ? { files: message.files } : {}),
      },
      occurredAt: new Date(Math.floor(Number(position) / 1000)),
      schemaVersion: 1,
    },
  ];
}

function deliveryOf(value: unknown): SlackDeliveryPayload | null {
  const record = recordOf(value);
  const message = recordOf(record.message);
  const strings = [record.organizationId, record.accountId, message.channel, message.ts];
  if (!strings.every((item) => typeof item === 'string' && item)) return null;
  if (typeof message.author !== 'string' || !message.author) return null;
  return {
    organizationId: String(record.organizationId),
    accountId: String(record.accountId),
    teamId: typeof record.teamId === 'string' ? record.teamId : '',
    message: {
      channel: String(message.channel),
      ts: String(message.ts),
      author: message.author,
      threadTs: typeof message.threadTs === 'string' ? message.threadTs : null,
      text: typeof message.text === 'string' ? message.text : '',
      files: typeof message.files === 'number' ? message.files : 0,
    },
  };
}

function recordOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}
