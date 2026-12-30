/**
 * The workspace event stream's vocabulary: what `GET /v1/events` sends the
 * console, one Server-Sent Event per change.
 *
 * An event says **that** something changed, never what it now is. The console
 * answers one by re-reading the endpoint it already reads for that thing, so
 * every read keeps its cache key, its authorization and its shape, and a
 * missed event costs one refetch rather than a wrong screen.
 *
 * A session's and a run's changes go to the streams of their workspace, and
 * so does a report sent to its Inbox. A host and its pairing tokens belong to
 * the person who paired them, not to a workspace, so theirs go to that
 * person's streams; so do a person's Inbox marks, WhatsApp numbers and Gmail
 * accounts, which are theirs alone.
 */
export const WORKSPACE_EVENT_TYPES = [
  /** A session's row changed: created, a start step landed, opened, failed, stopped, restarted, closed. */
  'session.changed',
  /** A host was paired, renamed or removed; one that comes online or goes offline sends nothing. */
  'host.changed',
  /** A pairing token was spent; `hostId` is the machine it paired. */
  'pairing.spent',
  /** An automation run was queued, started or finished. */
  'automationRun.changed',
  /** A task on Plan's board was created, changed or deleted, by a person or an agent. */
  'task.changed',
  /** A milestone was created, changed or deleted. */
  'milestone.changed',
  /** A project was made, changed or archived, by a person or a bot acting for one. */
  'project.changed',
  /** A bot's approval was raised, decided, expired, or its call ran; `botId` is whose. */
  'botApproval.changed',
  /** A bot sent the person a new notice (`notify`); `id` is the notice, `botId` whose. */
  'botNotice.changed',
  /** A bot's turn was queued or ended, so it may have started or stopped working; `botId` is whose. */
  'botTurn.changed',
  /** One of the person's Inbox marks was set or removed; sent to that person only. */
  'inboxMark.changed',
  /** A report was sent to the workspace's Inbox, or answered there; `id` is the report. */
  'inboxReport.changed',
  /** A page was published, replaced, shared, unshared or deleted in Artifacts; `id` is the artifact. */
  'artifact.changed',
  /** One of the person's WhatsApp numbers was lost, or linked again; sent to that person only. */
  'whatsappAccount.changed',
  /** Google dropped one of the person's Gmail accounts, or it was reconnected; sent to that person only. */
  'gmailConnection.changed',
] as const;

export type WorkspaceEventType = (typeof WORKSPACE_EVENT_TYPES)[number];

/** One change: its type, and ids alone. A field that says what the row now is does not compile. */
type Changed<
  Type extends WorkspaceEventType,
  Ids extends 'id' | 'itemKey' | `${string}Id` = 'id',
> = { type: Type } & Record<Ids, string>;

export type WorkspaceEvent =
  | Changed<'session.changed'>
  | Changed<'host.changed'>
  | Changed<'pairing.spent', 'id' | 'hostId'>
  | Changed<'automationRun.changed', 'id' | 'automationId'>
  | Changed<'task.changed'>
  | Changed<'milestone.changed'>
  | Changed<'project.changed'>
  | Changed<'botApproval.changed', 'id' | 'botId'>
  | Changed<'botNotice.changed', 'id' | 'botId'>
  | Changed<'botTurn.changed', 'id' | 'botId'>
  | Changed<'inboxMark.changed', 'itemKey'>
  | Changed<'inboxReport.changed'>
  | Changed<'artifact.changed'>
  | Changed<'whatsappAccount.changed'>
  | Changed<'gmailConnection.changed'>;

/**
 * The SSE `event:` name of the frame the API sends once a stream is
 * subscribed, before any change: from here on, every change is delivered.
 */
export const WORKSPACE_STREAM_READY = 'ready';

/** The SSE `event:` name every {@link WorkspaceEvent} is sent under; its `data` is the JSON. */
export const WORKSPACE_STREAM_EVENT = 'change';

/** Whether a parsed frame is one of {@link WorkspaceEvent}'s variants, with every field it names. */
export function isWorkspaceEvent(value: unknown): value is WorkspaceEvent {
  if (typeof value !== 'object' || value === null) return false;
  const event = value as Record<string, unknown>;
  if (event.type === 'inboxMark.changed') return typeof event.itemKey === 'string';
  if (typeof event.id !== 'string') return false;
  switch (event.type) {
    case 'session.changed':
    case 'host.changed':
    case 'task.changed':
    case 'milestone.changed':
    case 'project.changed':
    case 'inboxReport.changed':
    case 'artifact.changed':
    case 'whatsappAccount.changed':
    case 'gmailConnection.changed':
      return true;
    case 'pairing.spent':
      return typeof event.hostId === 'string';
    case 'automationRun.changed':
      return typeof event.automationId === 'string';
    case 'botApproval.changed':
    case 'botNotice.changed':
    case 'botTurn.changed':
      return typeof event.botId === 'string';
    default:
      return false;
  }
}
