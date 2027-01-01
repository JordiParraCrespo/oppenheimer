import { assignProps } from '@oppenheimer/frontend-core/kernel';
import {
  CODING_AGENTS,
  type CodingAgentId,
  isCodingAgentId,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import {
  CLOUD_AGENT_LABELS,
  CLOUD_AGENT_PROVIDER_LABELS,
  type CloudAgentProviderId,
  type CloudAgentStatus,
  cloudAgentIsActive,
} from '@oppenheimer/shared/schemas/cloud-agent';
import type {
  SessionAgentId,
  SessionGroup,
  SessionPlace,
  SessionState,
} from '@oppenheimer/shared/schemas/session';
import type { SessionAgentReport } from '@oppenheimer/shared/schemas/session-agent-report';
import type { SessionDecision } from '@oppenheimer/shared/schemas/session-decision';
import type { SessionHostReadState } from '@oppenheimer/shared/schemas/session-host-read';
import type {
  SessionShareAccess,
  SessionShareAudience,
} from '@oppenheimer/shared/schemas/session-share';
import type {
  OpenedSessionWindowResponse,
  SessionTerminalWindow,
  SessionWindowsResponse,
} from '@oppenheimer/shared/schemas/session-window';

/** What a session runs: a host's coding agent, or a vendor's in the cloud (`cursor`). */
export type SessionAgent = SessionAgentId;

/**
 * The last line the session's agent sent you (`runner sessions notify`):
 * the Inbox shows it until you mark it done. `id` is the host's, so a mark
 * on one never hides the next.
 */
export interface SessionNotice {
  id: string;
  text: string;
  at: Date;
}

/**
 * A cloud session's vendor half: whose agent it is, its page (which the
 * session's row opens), and what the vendor last said about its run.
 */
export interface SessionCloudRun {
  provider: CloudAgentProviderId;
  url: string | null;
  repositoryUrl: string;
  status: CloudAgentStatus;
  branch: string | null;
  pullRequestUrl: string | null;
  syncedAt: Date;
}

/**
 * The **derived group**: what the sidebar's dot shows, computed by the control
 * plane on every read and never stored.
 *
 * It is organised by what needs you rather than by what the process is doing,
 * which is why it is not the lifecycle below: a session that failed, one whose
 * agent is confirmed blocked and one whose launch has sat unready
 * for a minute are all `waiting-on-you`, however differently they got there.
 */
/**
 * The **stored lifecycle**: the fold of the session's append-only log.
 *
 * It answers whether the work is finished, not whether a process is running —
 * stopping a session does not move it, because the worktrees are still there and
 * the work is exactly as unfinished as it was.
 */
export type { SessionGroup, SessionState };

/** A delete asked for and not yet carried out by the host. */
export interface SessionCloseRequest {
  requestedAt: Date;
  /** Whether the delete may remove a worktree whose work is not pushed. */
  acceptUnpushedWork: boolean;
}

/** The host's refusal of a delete: its catalog code (`GIT_003`) and its own words. */
export interface SessionCloseRefusal {
  code: string;
  detail: string | null;
}

/** How the agent was started: the composer's foot row, as the API returns it. */
export interface SessionLaunch {
  /** Null runs the agent's own default. */
  model: string | null;
  /** Null for an agent with no approvals (the blank terminal). */
  permission: SessionPermission | null;
  /** Null leaves the agent its own default. */
  effort: SessionEffort | null;
}

/**
 * One repository checked out for one session, on its own branch.
 *
 * A session has zero or more: zero is a real session working in its own
 * directory with no git at all. `repository`, `baseBranch` and `branch` live
 * here rather than on the session because with several checkouts they are
 * per-checkout facts.
 */
export class SessionCheckoutEntity {
  constructor(
    public readonly id: string,
    public readonly installationId: string,
    /** GitHub's own id, as a string because the column is a bigint. */
    public readonly githubRepoId: string,
    /** A display snapshot of `owner/repo` from when the checkout was created. */
    public readonly repositoryFullName: string,
    public readonly directoryName: string,
    public readonly baseBranch: string,
    /** Always the session's own branch, never the base. */
    public readonly branch: string,
  ) {}

  /** Just `repo`, for a status line that has no room for the owner. */
  get repositoryName(): string {
    return this.repositoryFullName.split('/').at(-1) ?? this.repositoryFullName;
  }
}

/** A session's last finished turn: which one, and when it ended. */
export interface SessionLastReport {
  hash: string;
  at: Date;
}

/** A live session that has sat quiet past the deployment's threshold, computed by the backend. */
export interface SessionUnattended {
  key: string;
  since: Date;
  /** The threshold it crossed, in minutes: the number the Inbox card says. */
  afterMinutes: number;
}

/** One port a session's processes listen on, which its Browser tab can open. */
export interface SessionPort {
  port: number;
  /** The command listening on it ("node"), when the host said. */
  process: string | null;
}

/**
 * What the session's host said about its ports: the ports, or why it said
 * nothing (no link now, or a runner that cannot list them).
 */
export interface SessionPorts {
  state: SessionHostReadState;
  ports: SessionPort[];
}

/**
 * One of a session's terminal windows (tmux windows on its host): window 0
 * is the agent, 1 and up the plain shells its Terminal tab opened. `index` is
 * what an attach ticket's `window` names.
 */
export type SessionWindow = SessionTerminalWindow;

/**
 * What the session's host said about its windows: the windows, or why it
 * said nothing (no link now, or a runner too old to list them).
 */
export type SessionWindows = SessionWindowsResponse;

/** A shell just opened in the session, and every window after it. */
export type OpenedSessionWindow = OpenedSessionWindowResponse;

/**
 * What to open in a session's worktree: no agent (or `shell`) for a plain
 * shell, or a coding agent beside the session's own, started with the
 * `model`, `effort` and `permission` picked for it. Each one left out is the
 * session's own: its permission level always, its model and effort only when
 * the agent is the session's.
 */
export interface OpenSessionWindowInput {
  agent?: CodingAgentId;
  model?: string;
  effort?: SessionEffort;
  permission?: SessionPermission;
  /** The agent's first task, which it starts on; left out, it starts with none. */
  prompt?: string;
}

/** Where a session's port opens: its preview origin, with a ticket that lives a minute. */
export interface SessionPreview {
  url: string;
  expiresAt: Date;
}

/**
 * A single-use pass to one window of a session's terminal, as
 * `POST /sessions/{id}/attach-ticket` mints it. It travels in
 * `Sec-WebSocket-Protocol` and is redeemed by opening `url` on the API's origin.
 */
export interface AttachTicket {
  ticket: string;
  /** A path on the API's own origin, e.g. `/api/v1/relay/attach`. */
  url: string;
  expiresAt: Date;
  window: number;
}

/**
 * How a session's terminal is opened to people outside the workspace, as its
 * members see it: one share per session, at one address, `/s/<slug>`.
 */
export interface SessionShare {
  id: string;
  slug: string;
  /** `people`, the accounts on `people`; `link`, anyone signed in with the address. */
  audience: SessionShareAudience;
  access: SessionShareAccess;
  /** Lowercased emails; empty unless `audience` is `people`. */
  people: string[];
  /** `null` until its owner stops sharing. */
  expiresAt: Date | null;
  /** The person the share acts as, while their account is active. */
  sharedBy: { id: string; name: string; email: string } | null;
  updatedAt: Date;
}

/** What a guest may know about the session a share opens. */
export interface SharedSession {
  name: string;
  state: 'live' | 'stopped';
  access: SessionShareAccess;
  sharedBy: string | null;
  expiresAt: Date | null;
}

/** What a {@link SessionEntity} is made from: every field, the defaulted ones optional. */
export type SessionEntityProps = Pick<
  SessionEntity,
  | 'id'
  | 'organizationId'
  | 'projectId'
  | 'hostId'
  | 'name'
  | 'slug'
  | 'agent'
  | 'launch'
  | 'state'
  | 'lifecycle'
  | 'cwdCheckoutId'
  | 'checkouts'
  | 'stoppedAt'
  | 'hints'
  | 'createdAt'
  | 'place'
  | 'folderPath'
> &
  Partial<
    Pick<
      SessionEntity,
      | 'closeRequest'
      | 'closeRefusal'
      | 'observedSince'
      | 'lastEventAt'
      | 'stateSeq'
      | 'decision'
      | 'agentReport'
      | 'notice'
      | 'cloud'
      | 'cloudSessionId'
      | 'hidden'
      | 'botId'
      | 'parentSessionId'
      | 'unreadReport'
      | 'lastReport'
      | 'lastActivityAt'
      | 'muted'
      | 'unattended'
    >
  >;

/**
 * A session as the console needs it: a terminal, an agent, and where it runs
 * on a host — a set of checkouts the runner made (`worktree`), or a folder
 * already there that nothing is written into (`folder`).
 *
 * Two state words, because the API has two and they answer different questions:
 * `state` is the derived group the sidebar dot shows, and `lifecycle` is the
 * stored fold of the log.
 */
export class SessionEntity {
  readonly id!: string;
  readonly organizationId!: string;
  readonly projectId!: string;
  /** Null for a cloud session launched at its vendor, which no host started. */
  readonly hostId!: string | null;
  readonly name!: string;
  /** The directory name and the last segment of the branch. Immutable. */
  readonly slug!: string;
  readonly agent!: SessionAgent;
  readonly launch!: SessionLaunch;
  readonly state!: SessionGroup;
  readonly lifecycle!: SessionState;
  readonly cwdCheckoutId!: string | null;
  readonly checkouts!: SessionCheckoutEntity[];
  readonly stoppedAt!: Date | null;
  /** What the control plane could not do for the request that returned this. */
  readonly hints!: string[];
  readonly createdAt!: Date;
  readonly place!: SessionPlace;
  /** The folder a `folder` session runs in, absolute; null for a worktree session. */
  readonly folderPath!: string | null;
  /**
   * A delete the host has not carried out yet: the close is the host's to do, so
   * the session stays until it answers, and its next connection is sent it again.
   */
  readonly closeRequest: SessionCloseRequest | null = null;
  /** Why the host refused the last delete, until it is asked again. */
  readonly closeRefusal: SessionCloseRefusal | null = null;
  /**
   * When the agent entered the state it was last observed in; null until a
   * second report of it. A blocked wait is named by it (the Inbox).
   */
  readonly observedSince: Date | null = null;
  /** When the session's log last moved. */
  readonly lastEventAt: Date | null = null;
  /** Bumped on every change of `lifecycle`: one failure or launch told from the next. */
  readonly stateSeq: number = 0;
  /**
   * What the agent waits on you to decide, as the host read it: a question it
   * asked or a permission dialog; null when nothing is.
   */
  readonly decision: SessionDecision | null = null;
  /**
   * What the agent itself last said it is doing (OSC 7501): why it is
   * blocked, how far along it is, its message. Null when the host read the
   * state off its screen instead.
   */
  readonly agentReport: SessionAgentReport | null = null;
  /** The last line the agent sent you, kept until the session closes; null for none. */
  readonly notice: SessionNotice | null = null;
  /** The vendor half of a cloud session the control plane launched (Cursor's); null otherwise. */
  readonly cloud: SessionCloudRun | null = null;
  /**
   * A cloud session's id at its vendor, once its host has started it:
   * Claude Code's session (`session_…`) or Codex's task (`task_…`); null
   * before, and for every other session.
   */
  readonly cloudSessionId: string | null = null;
  /**
   * Left out of the sidebar until the reader shows hidden sessions: one a bot,
   * a script or the reader hid. Kept by the API, so every device agrees.
   */
  readonly hidden: boolean = false;
  /** The bot that started it; null for one a person, a script or an automation started. */
  readonly botId: string | null = null;
  /** The session whose agent started this one, which the sidebar draws it under; null for every other. */
  readonly parentSessionId: string | null = null;
  /**
   * The finished turn nobody has read yet (`turn:<seq>`), the same while it
   * stays unread whatever else the log records; null once read or with none.
   */
  readonly unreadReport: string | null = null;
  /** The last finished turn, read or not; null before any turn ended. */
  readonly lastReport: SessionLastReport | null = null;
  /** When conversation activity last occurred on this session. */
  readonly lastActivityAt: Date | null = null;
  /**
   * Whether the reader muted it from its row: never unattended for them. Kept
   * by the API per person, so every browser, device and client agrees.
   */
  readonly muted: boolean = false;
  /**
   * Non-null once this open session has sat quiet past the deployment's
   * threshold, unless it is moving, closing or muted (backend truth).
   */
  readonly unattended: SessionUnattended | null = null;

  constructor(props: SessionEntityProps) {
    assignProps(this, props);
  }

  /**
   * Whether it runs in a vendor's cloud, with no terminal here: Claude Code's,
   * whose page is claude.ai/code, or one launched at its vendor (`cloud`).
   */
  get isCloud(): boolean {
    return this.place === 'cloud';
  }

  /** Whether its vendor's run may still change on its own: the list keeps asking while it does. */
  get isCloudWorking(): boolean {
    return this.cloud !== null && cloudAgentIsActive(this.cloud.status);
  }

  /**
   * Where it runs, as one key a filter can compare: its host's id, or
   * `cloud:<vendor>` for a cloud session.
   */
  get runsOn(): string {
    return this.cloud ? `cloud:${this.cloud.provider}` : (this.hostId ?? '');
  }

  /**
   * The cloud session's page at its vendor, once it has one: claude.ai/code
   * for Claude Code's; for Codex, its legacy task page or current cloud thread;
   * for Antigravity, its app on the web, which names no page per conversation.
   */
  get cloudUrl(): string | null {
    if (!this.cloudSessionId) return null;
    if (this.agent === 'antigravity') return 'https://antigravity.google.com';
    const id = encodeURIComponent(this.cloudSessionId);
    if (this.agent !== 'codex') return `https://claude.ai/code/${id}`;
    return this.cloudSessionId.startsWith('task_')
      ? `https://chatgpt.com/codex/tasks/${id}`
      : `https://chatgpt.com/local/${id}`;
  }

  /**
   * The command that brings the cloud session's work into a terminal: Claude
   * Code's branch and conversation (`claude --teleport`), or a legacy Codex
   * task's diff, applied to the checkout it runs in (`codex apply`), or
   * Antigravity's conversation, opened in a terminal with `agy`. Null for a
   * thread on Codex's current cloud, which no command brings here.
   */
  get teleportCommand(): string | null {
    if (!this.cloudSessionId) return null;
    if (this.agent === 'antigravity') {
      return `agy --remote-agent --conversation=${this.cloudSessionId}`;
    }
    if (this.agent !== 'codex') return `claude --teleport ${this.cloudSessionId}`;
    // `codex apply` takes a legacy task (`task_…`); a thread on Codex's
    // current cloud has no command that brings it to a checkout.
    return this.cloudSessionId.startsWith('task_') ? `codex apply ${this.cloudSessionId}` : null;
  }

  /** Whether a delete is on its way to the host: the row reads "Deleting…". */
  get isClosing(): boolean {
    return this.closeRequest !== null;
  }

  /** Whether it runs in a folder of the host's own, with no checkout and nothing to push. */
  get isFolder(): boolean {
    return this.place === 'folder';
  }

  /**
   * Whether a terminal can be attached to right now.
   *
   * `open` and not stopped: a session the host has built and not ended. A
   * `starting` session has no PTY yet and a `resolved` one never will again.
   */
  get isLive(): boolean {
    return this.lifecycle === 'open' && this.stoppedAt === null;
  }

  /**
   * Whether the agent is at work right now: the `working` group of a session
   * that is up and not being deleted. `ready-for-review` draws green too, and
   * is done.
   */
  get isWorking(): boolean {
    return this.state === 'working' && this.isLive && !this.isClosing;
  }

  /** Whether the host closed it: pushed, removed its worktrees, done for good. */
  get isResolved(): boolean {
    return this.lifecycle === 'resolved';
  }

  /**
   * Whether the host has not picked this session up yet. One stopped before it
   * did is not on its way: it is stopped, and waits for a restart.
   */
  get isProvisioning(): boolean {
    return this.lifecycle === 'starting' && this.stoppedAt === null;
  }

  /** The checkout the agent was launched in, or the first one, or none. */
  get cwdCheckout(): SessionCheckoutEntity | undefined {
    const named = this.checkouts.find((checkout) => checkout.id === this.cwdCheckoutId);
    return named ?? this.checkouts[0];
  }

  /**
   * `repo · branch` for the status line, with a count when there are more; the
   * folder's path for a folder session (shortened under home where it is drawn);
   * the repository and, once it pushed one, the vendor's branch for a cloud one.
   */
  get scopeLabel(): string | null {
    if (this.isFolder) return this.folderPath;
    if (this.cloud) {
      const repository = repositoryNameOf(this.cloud.repositoryUrl);
      return this.cloud.branch ? `${repository} · ${this.cloud.branch}` : repository;
    }
    const checkout = this.cwdCheckout;
    if (!checkout) return null;
    const extra = this.checkouts.length - 1;
    const base = `${checkout.repositoryName} · ${checkout.branch}`;
    return extra > 0 ? `${base} +${extra}` : base;
  }

  /** Whether the command that made this session never reached its host. */
  get isHostOffline(): boolean {
    return this.hints.includes('host_offline');
  }

  /** The same session in another project: what a list draws while a move to it is on its way. */
  inProject(projectId: string): SessionEntity {
    return this.with({ projectId });
  }

  /**
   * A copy with `overrides` applied. The copy is of every field the session
   * holds, so a field added later is carried without being listed here.
   */
  with(overrides: Partial<SessionEntityProps>): SessionEntity {
    return new SessionEntity({ ...this, ...overrides });
  }
}

/** One repository to check out, as New session names it. */
export interface CreateSessionCheckout {
  /** Our installation row's UUID, never GitHub's numeric installation id. */
  installationId: string;
  githubRepoId: number;
  /** Absent takes the repository's default branch. */
  baseBranch?: string;
}

/** What New session posts: the chips, the foot row, and the first task. */
export type CreateSessionInput = CreateSessionCommon &
  (CreateWorktreeSession | CreateFolderSession);

/**
 * A new worktree: the runner clones and cuts a branch. With `cloud`, the host
 * starts the task in Claude Code's cloud from that repository instead, and
 * keeps nothing: Claude Code only, with a prompt.
 */
export interface CreateWorktreeSession {
  /**
   * At least one, at most `MAX_SESSION_CHECKOUTS`, each a different repository: the
   * runner makes one worktree per checkout. The first is where the agent starts
   * unless `cwdGithubRepoId` names another.
   */
  checkouts: [CreateSessionCheckout, ...CreateSessionCheckout[]];
  /** Which checkout the agent is launched in. Must name one of `checkouts`. */
  cwdGithubRepoId?: number;
  cloud?: boolean;
  /**
   * A Codex cloud session's environment id, from ChatGPT Settings → Codex
   * Cloud: absent, the host starts the task in Codex's default environment
   * with the repository.
   */
  codexEnvironment?: string;
  /**
   * A Claude Code cloud session to continue in this worktree
   * (`claude --teleport`) instead of starting a conversation: one checkout,
   * and no first task.
   */
  teleport?: string;
  folder?: never;
}

/** A folder already on the host, opened as it is: nothing is cloned or written. */
export interface CreateFolderSession {
  /** Absolute, on the host. */
  folder: string;
  checkouts?: never;
  cwdGithubRepoId?: never;
  cloud?: never;
  codexEnvironment?: never;
  teleport?: never;
}

interface CreateSessionCommon {
  hostId: string;
  agent: CodingAgentId;
  launch?: Partial<SessionLaunch>;
  /** The composer's first task. It names the session and reaches the agent. */
  prompt?: string;
  /** Images uploaded with `uploadAttachment`, given to the agent with the task. */
  attachmentIds?: string[];
  name?: string;
  projectId?: string;
}

/**
 * What New session posts for a session in a vendor's cloud: the vendor, the
 * project, one repository, the first task and a model. There is no host,
 * folder or permission level to name.
 */
export interface StartCloudSessionInput {
  provider: CloudAgentProviderId;
  projectId?: string;
  /** The person's name for the session; absent, it is named from its conversation. */
  name?: string;
  checkout: CreateSessionCheckout;
  prompt: string;
  /** Absent is the vendor's own default. */
  model?: string;
}

/** What a host is asked to get ready while New session is still being written. */
export interface PrepareSessionInput {
  hostId: string;
  checkouts: [CreateSessionCheckout, ...CreateSessionCheckout[]];
}

/** An image uploaded for a first task, waiting for the create that names it. */
export interface SessionAttachment {
  id: string;
  mediaType: string;
  size: number;
}

/** `owner/name` of a GitHub repository URL, the URL itself for anything else. */
export function repositoryNameOf(url: string): string {
  const match = /^https:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url);
  return match ? match[1] : url;
}

/** What an agent is called on screen: the host catalog's name, or a cloud agent's vendor's. */
export function sessionAgentLabel(agent: SessionAgent): string {
  return isCodingAgentId(agent) ? CODING_AGENTS[agent].label : CLOUD_AGENT_LABELS[agent];
}

/** What a cloud vendor is called on screen, as a place a session runs. */
export function cloudProviderLabel(provider: CloudAgentProviderId): string {
  return CLOUD_AGENT_PROVIDER_LABELS[provider];
}
