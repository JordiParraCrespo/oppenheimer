import {
  type CloudSessionState,
  type CreateSessionDto,
  placeOfCreate,
  type StartCloudSessionDto,
  type UserId,
} from '@oppenheimer/shared';
import { effortLevelFor } from '@oppenheimer/shared/agents';
import {
  type ObservedAgentState,
  SESSION_FILE_MEDIA_TYPES,
  type SessionFileMediaType,
  type SessionFirstPromptPayload,
} from '@oppenheimer/shared/protocol';
import { cloudRunLogEntries } from './cloud/cloud-session-sync.policy';
import type { CloudRunReport } from './cloud/session-cloud-run.entity';
import type { SessionLaunchFile } from './launch/session-launch-file.types';
import {
  CLOSED_SESSION_STATE,
  launchPermissionFor,
  SESSION_EVENT_KINDS,
  type SessionAgent,
  type SessionFold,
  type SessionLaunchFold,
} from './session-state.policy';
import { WorkSessionEntity } from './work-session.entity';
import type { NewSessionEvent } from './work-session-event.entity';

/**
 * The entries the API itself writes to a session's log: what a create request
 * owes it, what a cloud vendor's answer owes it, and what the extension's report
 * owes it. They are the session's facts (the fold projects them into its
 * columns), so they are built here, beside the rules that read them, and the
 * repository only appends what it is handed.
 */

/**
 * What the extension saw a cloud session doing on claude.ai, in the observed
 * vocabulary a runner's screen reading uses, so its dot is drawn by the same
 * rules as any other (`session-group.policy.ts`). A failed turn waits on the
 * person as a question does; a finished one is ready for a prompt.
 */
const CLOUD_OBSERVED: Record<CloudSessionState, ObservedAgentState> = {
  running: 'working',
  'needs-input': 'blocked',
  failed: 'blocked',
  done: 'done',
  stopped: 'done',
};

export function cloudObservedState(cloudState: CloudSessionState): ObservedAgentState {
  return CLOUD_OBSERVED[cloudState];
}

/**
 * Why the extension's report has nothing to add to a session, or null when it
 * has. It reports every minute, so what the log already says is a `repeat`; the
 * second report of `blocked` is not, because that one starts the clock on
 * "waiting on you" (`observedSince`). A `closed` session is seen no more.
 */
export function cloudReportRefusal(
  fold: Pick<SessionFold, 'state' | 'lastObservedState' | 'observedSince'>,
  cloudState: CloudSessionState,
): 'closed' | 'repeat' | null {
  if (fold.state === CLOSED_SESSION_STATE) return 'closed';
  const state = cloudObservedState(cloudState);
  const confirmsBlocked = state === 'blocked' && fold.observedSince === null;
  return fold.lastObservedState === state && !confirmsBlocked ? 'repeat' : null;
}

/** The extension's report as the log's `agent.observed`, keyed to its command and session. */
export function cloudObservedEntry(
  commandId: string,
  session: WorkSessionEntity,
  cloudState: CloudSessionState,
): NewSessionEvent {
  return {
    idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
      `${commandId}:${session.id}`,
      SESSION_EVENT_KINDS.AGENT_OBSERVED,
    ),
    source: 'api',
    kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
    payload: { state: cloudObservedState(cloudState), cloudState },
  };
}

/**
 * The entries a create request owes its log: one action, one transaction.
 *
 * At most three. `session.requested` states the launch, which the launch columns
 * project, and for a folder session the folder. `session.cwd_set` is an entry,
 * not a column write, because a later "work in this checkout instead" is the same
 * entry; a folder session has no checkout to work in, so it gets none.
 * `prompt.first` carries the composer's task, and is absent rather than empty
 * when there was none.
 */
export function requestEntries(props: {
  commandId: string;
  userId: UserId;
  input: CreateSessionDto;
  /** The first task's images, already parked for the host. */
  images?: readonly SessionLaunchFile[];
  checkouts: number;
  cwdCheckoutId: string | null;
  /** The session's project's name: the Remote Agents project an Antigravity cloud create opens in. */
  remoteProject?: string;
}): NewSessionEvent[] {
  const { input } = props;
  const key = (kind: string) => WorkSessionEntity.apiIdempotencyKey(props.commandId, kind);
  const events: NewSessionEvent[] = [
    {
      idempotencyKey: key(SESSION_EVENT_KINDS.REQUESTED),
      source: 'api',
      kind: SESSION_EVENT_KINDS.REQUESTED,
      payload: {
        agent: input.agent,
        hostId: input.hostId,
        checkouts: props.checkouts,
        place: placeOfCreate(input),
        ...(input.folder ? { folder: input.folder } : {}),
        requestedByUserId: props.userId,
        launch: launchOf(
          input.agent,
          input.launch,
          input.codexEnvironment,
          input.teleport,
          input.cloud ? props.remoteProject : undefined,
        ),
      },
    },
  ];
  if (!input.folder) {
    events.push({
      idempotencyKey: key(SESSION_EVENT_KINDS.CWD_SET),
      source: 'api',
      kind: SESSION_EVENT_KINDS.CWD_SET,
      payload: { checkoutId: props.cwdCheckoutId },
    });
  }
  if (input.hidden) events.push(hiddenEntry(props.commandId));
  if (input.prompt) {
    events.push({
      idempotencyKey: firstPromptKey(props.commandId),
      source: 'api',
      kind: SESSION_EVENT_KINDS.PROMPT_FIRST,
      payload: {
        text: input.prompt,
        ...(props.images?.length ? { images: [...props.images] } : {}),
      } satisfies FirstPromptPayload,
    });
  }
  return events;
}

/**
 * The first entries of a Claude Code cloud session started on claude.ai that
 * the browser extension brought here: the request, as a cloud session's says
 * it, marked `adopted`, and the start, which records its claude.ai id the way
 * a runner's `session.started` does for one a host started. Keyed on the
 * claude.ai id, so two batches adopting it at once write them once.
 */
export function adoptedCloudEntries(props: {
  userId: UserId;
  cloudSessionId: string;
}): NewSessionEvent[] {
  const key = (kind: string) =>
    WorkSessionEntity.apiIdempotencyKey(`adopt:${props.cloudSessionId}`, kind);
  return [
    {
      idempotencyKey: key(SESSION_EVENT_KINDS.REQUESTED),
      source: 'api',
      kind: SESSION_EVENT_KINDS.REQUESTED,
      payload: {
        agent: 'claude-code',
        place: 'cloud',
        adopted: true,
        requestedByUserId: props.userId,
        launch: launchOf('claude-code', undefined),
      },
    },
    {
      idempotencyKey: key(SESSION_EVENT_KINDS.STARTED),
      source: 'api',
      kind: SESSION_EVENT_KINDS.STARTED,
      payload: {
        agentSessionId: props.cloudSessionId,
        cloudUrl: claudeCodeSessionUrl(props.cloudSessionId),
        checkouts: [],
      },
    },
  ];
}

/** Where a Claude Code cloud session is open on claude.ai. */
function claudeCodeSessionUrl(cloudSessionId: string): string {
  return `https://claude.ai/code/${cloudSessionId}`;
}

/** The idempotency key that adopts a claude.ai session once per workspace. */
export function adoptionKey(cloudSessionId: string): string {
  return `claude-cloud:${cloudSessionId}`;
}

/**
 * A cloud session's first entries: the request, as a host session's says it
 * (no host, the place `cloud`), and the first task. The vendor's first answer
 * follows as entries of its own (`cloudRunEntries`).
 */
export function cloudRequestEntries(props: {
  commandId: string;
  userId: UserId;
  agent: SessionAgent;
  input: StartCloudSessionDto;
}): NewSessionEvent[] {
  const key = (kind: string) => WorkSessionEntity.apiIdempotencyKey(props.commandId, kind);
  return [
    {
      idempotencyKey: key(SESSION_EVENT_KINDS.REQUESTED),
      source: 'api',
      kind: SESSION_EVENT_KINDS.REQUESTED,
      payload: {
        agent: props.agent,
        provider: props.input.provider,
        place: 'cloud',
        requestedByUserId: props.userId,
        launch: launchOf(props.agent, { model: props.input.model }),
      },
    },
    {
      idempotencyKey: firstPromptKey(props.commandId),
      source: 'api',
      kind: SESSION_EVENT_KINDS.PROMPT_FIRST,
      payload: { text: props.input.prompt },
    },
    ...(props.input.hidden ? [hiddenEntry(props.commandId)] : []),
  ];
}

/**
 * The entry that hides or shows a session in the console's sidebar. A create
 * asked to start hidden writes it with its request, so the row is hidden from
 * its first read.
 */
export function visibilityEntry(commandId: string, hidden: boolean): NewSessionEvent {
  return {
    idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
      commandId,
      SESSION_EVENT_KINDS.VISIBILITY_SET,
    ),
    source: 'api',
    kind: SESSION_EVENT_KINDS.VISIBILITY_SET,
    payload: { hidden },
  };
}

/** What kind of human or chat activity moved a session's quiet clock. */
export type SessionInteractionSource =
  | 'terminal'
  | 'cloud-reply'
  | 'cloud-events'
  | 'cloud-transcript';

/** Records conversation activity so the idle timer resets. */
export function interactedEntry(
  idempotencyKey: string,
  source: SessionInteractionSource,
): NewSessionEvent {
  return {
    idempotencyKey,
    source: 'api',
    kind: SESSION_EVENT_KINDS.INTERACTED,
    payload: { source },
  };
}

/** The person read the report `hash` names: the session's blue dot clears. */
export function reportAcknowledgedEntry(commandId: string, hash: string): NewSessionEvent {
  return {
    idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
      commandId,
      SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED,
    ),
    source: 'api',
    kind: SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED,
    payload: { hash },
  };
}

function hiddenEntry(commandId: string): NewSessionEvent {
  return visibilityEntry(commandId, true);
}

/** The entries a vendor's report owes the log (`cloudRunLogEntries`), as the API writes them. */
export function cloudRunEntries(report: CloudRunReport, now: Date): NewSessionEvent[] {
  return cloudRunLogEntries(report.runId, report.status).map((entry) => ({
    ...entry,
    source: 'api',
    occurredAt: now,
  }));
}

/**
 * The launch a request states, with the absences filled in.
 *
 * An absent level is `ask` — the one that asks before every action — and never
 * anything else: a default that escalated is the single mistake this field must
 * not make. An agent with no
 * approvals records no level at all (`launchPermissionFor`), and an effort
 * the model does not offer is not recorded (`effortLevelFor`).
 */
export function launchOf(
  agent: SessionAgent,
  launch: CreateSessionDto['launch'],
  environment?: string,
  teleport?: string,
  remoteProject?: string,
): SessionLaunchFold {
  const project = agent === 'antigravity' && remoteProject ? remoteProject : null;
  return {
    model: launch?.model ?? null,
    permission: launchPermissionFor(agent, launch?.permission, project),
    effort: effortLevelFor(agent, launch?.model ?? null, launch?.effort),
    environment: environment ?? null,
    teleport: teleport ?? null,
    remoteProject: project,
  };
}

/**
 * What keys the `prompt.first` entry of a create request — and therefore the
 * name derived from it, so the title is keyed on the prompt that caused it.
 */
export function firstPromptKey(commandId: string): string {
  return WorkSessionEntity.apiIdempotencyKey(commandId, SESSION_EVENT_KINDS.PROMPT_FIRST);
}

/** What a `prompt.first` entry carries: the task's text, and the images it names. */
export interface FirstPromptPayload extends SessionFirstPromptPayload {
  text: string;
  images?: SessionLaunchFile[];
}

/**
 * A `prompt.first` payload read back, for a create sent again. Null when it
 * carries no text. An entry written before images existed, or one a runner
 * wrote off the transcript, names none; an item that is not a file this build
 * knows is dropped rather than sent to a host.
 */
export function readFirstPrompt(payload: unknown): Required<FirstPromptPayload> | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { text, images } = payload as { [K in keyof FirstPromptPayload]?: unknown };
  if (typeof text !== 'string') return null;
  return { text, images: Array.isArray(images) ? images.flatMap(launchFileOf) : [] };
}

/** One listed image as the host is sent it, or none when it is not one. */
function launchFileOf(item: unknown): SessionLaunchFile[] {
  if (typeof item !== 'object' || item === null) return [];
  const { imageId, mediaType } = item as { [K in keyof SessionLaunchFile]?: unknown };
  if (typeof imageId !== 'string' || !isSessionFileMediaType(mediaType)) return [];
  return [{ imageId, mediaType }];
}

function isSessionFileMediaType(value: unknown): value is SessionFileMediaType {
  return (SESSION_FILE_MEDIA_TYPES as readonly unknown[]).includes(value);
}
