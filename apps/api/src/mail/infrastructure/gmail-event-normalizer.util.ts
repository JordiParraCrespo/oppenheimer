import { createHash } from 'node:crypto';
import type {
  ExternalEvent,
  InboundDelivery,
} from '../../inbound-events/domain/external-event.types';
import { EXTERNAL_CONTEXT_BODY_MAX } from '../../inbound-events/domain/external-event.types';
import type { GmailMessageSummary } from './gmail-provider.port';

/** What the poll hands the hub as one delivery: the new mail of one account, since one history mark. */
export type GmailDeliveryPayload = {
  connectionId: string;
  organizationId: string;
  accountEmail: string;
  messages: GmailDeliveredMessage[];
};

export type GmailDeliveredMessage = {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  snippet: string;
  /** ISO 8601; when Gmail received it. */
  date: string;
  /** The watched queries it matched: a trigger with a query fires when its query is here. */
  matched: string[];
  /** Whether it arrived in the inbox: a trigger for any mail fires only then. */
  inbox: boolean;
};

/** One account's taken mail as the poll hands it to the hub. */
export function toGmailDelivery(
  connection: { id: string; organizationId: string; accountEmail: string },
  summaries: readonly GmailMessageSummary[],
  taken: readonly { id: string; matched: string[]; inbox: boolean }[],
): GmailDeliveryPayload {
  return {
    connectionId: connection.id,
    organizationId: connection.organizationId,
    accountEmail: connection.accountEmail,
    messages: summaries.map((summary) => {
      const took = taken.find(({ id }) => id === summary.id);
      return {
        id: summary.id,
        threadId: summary.threadId,
        from: summary.from,
        subject: summary.subject,
        snippet: summary.snippet,
        date: (summary.date ?? new Date()).toISOString(),
        matched: took?.matched ?? [],
        inbox: took?.inbox ?? false,
      };
    }),
  };
}

/** The hub's event name for a poll's delivery. */
export const GMAIL_DELIVERY_EVENT = 'mail_received';

/**
 * A poll's delivery as catalog events: one
 * `mail_received` per message, unique per account and message so a message
 * read twice is one event. Who wrote it, the subject and the snippet are the
 * sender's, so they are the event's untrusted context, never its attributes;
 * the attributes are the list of watched queries it matched, which a
 * trigger's filter is found in, and whether it reached the inbox, which a
 * trigger for any mail needs. Pure.
 */
export function normalizeGmailDelivery(delivery: InboundDelivery): ExternalEvent[] {
  const payload = deliveryOf(delivery.payload);
  if (!payload) return [];
  return payload.messages.map((message) => ({
    source: 'gmail',
    type: 'mail_received',
    externalId: `${payload.connectionId}:${message.id}`,
    subject: { kind: 'gmail_connection', ref: payload.connectionId, name: payload.accountEmail },
    actor: { login: message.from || null, isOwnApp: false },
    attributes: { query: message.matched, inbox: message.inbox },
    context: {
      ref: message.id,
      title: message.subject,
      body: message.snippet.slice(0, EXTERNAL_CONTEXT_BODY_MAX),
      from: message.from,
      threadId: message.threadId,
      url: messageUrl(payload.accountEmail, message.id),
    },
    occurredAt: new Date(message.date),
    schemaVersion: 1,
  }));
}

/** A tracked watch's delivery: what it has to tell, for its own trigger alone. */
export const GMAIL_TRACK_DELIVERY_EVENT = 'mail_tracked';

export type GmailTrackDeliveryPayload = {
  connectionId: string;
  organizationId: string;
  accountEmail: string;
  triggerId: string;
  /** The trigger's query, which its filter is found in; null for one on the inbox. */
  query: string | null;
  /** A digest of the changes: the same changes told twice are one event. */
  changeId: string;
  /** Whether it is a catch-up after a first watch, a re-enable or a gap, rather than new mail. */
  catchUp: boolean;
  changes: GmailTrackedChange[];
  /** Changes past the ones listed, counted. */
  more: number;
};

export type GmailTrackedChange = {
  key: string;
  state: string;
  previous: string | null;
  messageId: string;
  subject: string;
  from: string;
  /** ISO 8601; when Gmail received the mail that said it. */
  date: string;
};

/** A tracked watch's changes as the poll hands them to the hub, the mail that said each beside it. */
export function toGmailTrackDelivery(
  connection: { id: string; organizationId: string; accountEmail: string },
  watch: { triggerId: string; query: string | null },
  catchUp: boolean,
  changes: readonly (Omit<GmailTrackedChange, 'subject' | 'from' | 'date'> & { at: Date })[],
  mail: readonly Pick<GmailMessageSummary, 'id' | 'subject' | 'from'>[],
  listed: number,
): GmailTrackDeliveryPayload {
  const told = JSON.stringify(
    changes.map(({ key, state, previous, messageId }) => [key, state, previous, messageId]),
  );
  return {
    connectionId: connection.id,
    organizationId: connection.organizationId,
    accountEmail: connection.accountEmail,
    triggerId: watch.triggerId,
    query: watch.query,
    changeId: createHash('sha256').update(told).digest('hex').slice(0, 32),
    catchUp,
    changes: changes.slice(0, listed).map((change) => {
      const said = mail.find(({ id }) => id === change.messageId);
      return {
        key: change.key,
        state: change.state,
        previous: change.previous,
        messageId: change.messageId,
        subject: said?.subject ?? '',
        from: said?.from ?? '',
        date: change.at.toISOString(),
      };
    }),
    more: Math.max(0, changes.length - listed),
  };
}

/**
 * A tracked watch's delivery as one catalog event, whatever number of mails
 * it read, so a catch-up is one wake and never one per old mail. Addressed
 * to its trigger (`forTrigger`): no other trigger fires on it, and a plain
 * new-mail event never wakes a tracked watch. Its id is the changes' digest,
 * so a delivery repeated after a lost write wakes nothing twice. What the
 * mail said (subjects, senders) is the event's untrusted context; its
 * attributes are the trigger, its query and whether it is a catch-up. Pure.
 */
export function normalizeGmailTrackDelivery(delivery: InboundDelivery): ExternalEvent[] {
  const payload = trackDeliveryOf(delivery.payload);
  if (!payload || payload.changes.length === 0) return [];
  const [first] = payload.changes;
  const lines = payload.changes.map(
    (change) =>
      `${change.key}: ${change.state}${change.previous ? ` (was ${change.previous})` : ''} — ${change.subject} — ${change.from}`,
  );
  if (payload.more > 0) lines.push(`+${payload.more}`);
  return [
    {
      source: 'gmail',
      type: 'mail_received',
      externalId: `${payload.connectionId}:track:${payload.triggerId}:${payload.changeId}`,
      subject: { kind: 'gmail_connection', ref: payload.connectionId, name: payload.accountEmail },
      actor: { login: null, isOwnApp: false },
      attributes: {
        query: payload.query ? [payload.query] : [],
        inbox: true,
        forTrigger: payload.triggerId,
        catchUp: payload.catchUp,
      },
      context: {
        ref: first.key,
        title: `${first.key}: ${first.state}`,
        body: codePoints(lines.join('\n'), EXTERNAL_CONTEXT_BODY_MAX),
        changed: payload.changes.length + payload.more,
        catchUp: payload.catchUp,
        url: messageUrl(payload.accountEmail, first.messageId),
      },
      // When it was read: a catch-up's mail can be days old and is still news now.
      occurredAt: delivery.receivedAt,
      schemaVersion: 1,
    },
  ];
}

function trackDeliveryOf(input: Record<string, unknown>): GmailTrackDeliveryPayload | null {
  const { connectionId, organizationId, accountEmail, triggerId, query, changeId } = input;
  if (typeof connectionId !== 'string' || typeof accountEmail !== 'string') return null;
  if (typeof triggerId !== 'string' || typeof changeId !== 'string') return null;
  if (!Array.isArray(input.changes)) return null;
  return {
    connectionId,
    organizationId: typeof organizationId === 'string' ? organizationId : '',
    accountEmail,
    triggerId,
    query: typeof query === 'string' ? query : null,
    changeId,
    catchUp: input.catchUp === true,
    changes: input.changes.flatMap((change: unknown) => {
      const read = changeOf(change);
      return read ? [read] : [];
    }),
    more: typeof input.more === 'number' ? input.more : 0,
  };
}

function changeOf(input: unknown): GmailTrackedChange | null {
  if (typeof input !== 'object' || input === null) return null;
  const record = input as Record<string, unknown>;
  const text = (key: string): string =>
    typeof record[key] === 'string' ? (record[key] as string) : '';
  if (!text('key') || !text('state') || !text('messageId')) return null;
  return {
    key: text('key'),
    state: text('state'),
    previous: text('previous') || null,
    messageId: text('messageId'),
    subject: text('subject'),
    from: text('from'),
    date: text('date'),
  };
}

function messageUrl(accountEmail: string, messageId: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(accountEmail)}#all/${encodeURIComponent(messageId)}`;
}

/** At most `max` code points, never half of one. */
function codePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length > max ? points.slice(0, max).join('') : text;
}

/** The poll's payload read back from the stored delivery, or null when it is not one. */
function deliveryOf(input: Record<string, unknown>): GmailDeliveryPayload | null {
  const { connectionId, organizationId, accountEmail, messages } = input;
  if (typeof connectionId !== 'string' || typeof accountEmail !== 'string') return null;
  if (!Array.isArray(messages)) return null;
  return {
    connectionId,
    organizationId: typeof organizationId === 'string' ? organizationId : '',
    accountEmail,
    messages: messages.flatMap((message: unknown) => {
      const read = messageOf(message);
      return read ? [read] : [];
    }),
  };
}

function messageOf(input: unknown): GmailDeliveredMessage | null {
  if (typeof input !== 'object' || input === null) return null;
  const text = (key: string): string => {
    const value = (input as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : '';
  };
  const matched = (input as Record<string, unknown>).matched;
  const id = text('id');
  if (!id) return null;
  return {
    id,
    threadId: text('threadId'),
    from: text('from'),
    subject: text('subject'),
    snippet: text('snippet'),
    date: text('date') || new Date(0).toISOString(),
    matched: Array.isArray(matched)
      ? matched.filter((query): query is string => typeof query === 'string')
      : [],
    // A delivery stored before this field wakes no trigger for any mail.
    inbox: (input as Record<string, unknown>).inbox === true,
  };
}
