import {
  type CreateSessionRequest,
  heyApiSdk,
  type OpenSessionWindowRequest,
  type SessionCheckoutResponseDto,
  type SessionResponseDto,
  type SessionShareResponseDto,
  type SessionTerminalWindowDto,
  type StartCloudSessionRequest,
} from '@oppenheimer/api-client';
import { AppError, callApi } from '@oppenheimer/frontend-core';
import { PAGINATION } from '@oppenheimer/shared/constants';
import { SESSION_FILE_MAX_BYTES } from '@oppenheimer/shared/protocol';
import { SESSIONS_QUERY_MAX } from '@oppenheimer/shared/schemas/session';
import type {
  AnswerSessionDecisionDto,
  SessionDecision,
} from '@oppenheimer/shared/schemas/session-decision';
import type { PutSessionShareDto } from '@oppenheimer/shared/schemas/session-share';
import { injectable } from 'inversify';
import { CONSUMER_CONFIG } from '../../config';
import type { CloudChatPage } from './chat/cloud-chat-feed';
import {
  type AttachTicket,
  type ClosedSessionsPage,
  type CreateSessionInput,
  type OpenedSessionWindow,
  type OpenSessionWindowInput,
  type PrepareSessionInput,
  type SessionAttachment,
  SessionCheckoutEntity,
  SessionEntity,
  type SessionPorts,
  type SessionPreview,
  type SessionShare,
  type SessionWindow,
  type SessionWindows,
  type SharedSession,
  type StartCloudSessionInput,
} from './session.entity';
import type { AttentionBucket } from './session-attention';
import { type SessionStartEntry, settlesStart, toStartEntry } from './session-steps';
import { SessionsErrors } from './sessions.errors';

/**
 * The wire shapes come from the generated client (`pnpm generate:api-client`,
 * from the API's own OpenAPI), so a field the API renames cannot stay right
 * here and wrong there. Call the generated operations rather than composing
 * URLs by hand.
 */

function toCheckout(data: SessionCheckoutResponseDto): SessionCheckoutEntity {
  return new SessionCheckoutEntity(
    data.id,
    data.installationId,
    data.githubRepoId,
    data.repositoryFullName,
    data.directoryName,
    data.baseBranch,
    data.branch,
  );
}

function toShare(data: SessionShareResponseDto): SessionShare {
  return {
    id: data.id,
    slug: data.slug,
    audience: data.audience,
    access: data.access,
    people: data.people,
    expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
    sharedBy: data.sharedBy ?? null,
    updatedAt: new Date(data.updatedAt),
  };
}

function toTicket(data: { ticket: string; url: string; expiresAt: string; window: number }) {
  return {
    ticket: data.ticket,
    url: data.url,
    expiresAt: new Date(data.expiresAt),
    window: data.window,
  };
}

/** The decision as the console holds it; what the API leaves out is null. */
function toDecision(data: SessionResponseDto['decision']): SessionDecision | null {
  if (!data) return null;
  if (data.kind === 'permission') {
    return {
      kind: 'permission',
      id: data.id,
      title: data.title,
      detail: data.detail ?? null,
      options: data.options.map((option) => ({ label: option.label })),
    };
  }
  return {
    kind: 'question',
    id: data.id,
    questions: data.questions.map((question) => ({
      header: question.header ?? null,
      question: question.question,
      multiSelect: question.multiSelect,
      options: question.options.map((option) => ({
        label: option.label,
        description: option.description ?? null,
      })),
    })),
  };
}

function toEntity(data: SessionResponseDto): SessionEntity {
  return new SessionEntity({
    id: data.id,
    organizationId: data.organizationId,
    projectId: data.projectId,
    hostId: data.hostId,
    name: data.name,
    slug: data.slug,
    agent: data.agent,
    launch: {
      model: data.launch.model ?? null,
      permission: data.launch.permission ?? null,
      effort: data.launch.effort ?? null,
    },
    state: data.state,
    lifecycle: data.lifecycle,
    cwdCheckoutId: data.cwdCheckoutId ?? null,
    checkouts: data.checkouts.map(toCheckout),
    stoppedAt: data.stoppedAt ? new Date(data.stoppedAt) : null,
    hints: data.hints ?? [],
    createdAt: new Date(data.createdAt),
    place: data.place,
    folderPath: data.folderPath ?? null,
    closeRequest: data.closeRequest
      ? {
          requestedAt: new Date(data.closeRequest.requestedAt),
          acceptUnpushedWork: data.closeRequest.acceptUnpushedWork,
        }
      : null,
    closeRefusal: data.closeRefusal
      ? { code: data.closeRefusal.code, detail: data.closeRefusal.detail ?? null }
      : null,
    observedSince: data.observedSince ? new Date(data.observedSince) : null,
    lastEventAt: data.lastEventAt ? new Date(data.lastEventAt) : null,
    stateSeq: data.stateSeq ?? 0,
    decision: toDecision(data.decision),
    agentReport: data.agentReport
      ? {
          state: data.agentReport.state,
          kind: data.agentReport.kind ?? null,
          progress: data.agentReport.progress ?? null,
          message: data.agentReport.message ?? null,
          title: data.agentReport.title ?? null,
        }
      : null,
    notice: data.notice
      ? { id: data.notice.id, text: data.notice.text, at: new Date(data.notice.at) }
      : null,
    cloud: data.cloud
      ? {
          provider: data.cloud.provider,
          url: data.cloud.url ?? null,
          repositoryUrl: data.cloud.repositoryUrl,
          status: data.cloud.status,
          branch: data.cloud.branch ?? null,
          pullRequestUrl: data.cloud.pullRequestUrl ?? null,
          syncedAt: new Date(data.cloud.syncedAt),
        }
      : null,
    cloudSessionId: data.cloudSessionId ?? null,
    hidden: data.hidden ?? false,
    botId: data.botId ?? null,
    parentSessionId: data.parentSessionId ?? null,
    unreadReport: data.unreadReport ?? null,
    lastReport: data.lastReport
      ? { hash: data.lastReport.hash, at: new Date(data.lastReport.at) }
      : null,
    lastActivityAt: data.lastActivityAt ? new Date(data.lastActivityAt) : null,
    muted: data.muted ?? false,
    unattended: data.unattended
      ? {
          key: data.unattended.key,
          since: new Date(data.unattended.since),
          afterMinutes: data.unattended.afterMinutes,
        }
      : null,
  });
}

/**
 * `launch` is sent only when the caller chose something: an empty object would
 * be the API's defaults spelled out by a client that did not know them, and the
 * one default that matters — the permission level — is the API's to state.
 */
export function toStartCloudSessionRequest(
  input: StartCloudSessionInput,
): StartCloudSessionRequest {
  return {
    provider: input.provider,
    checkout: input.checkout,
    prompt: input.prompt,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.model ? { model: input.model } : {}),
  };
}

/**
 * The open's body: nothing for a plain shell (`shell` included, which the API
 * refuses as an agent), and for an agent its id with each launch choice that
 * was made and its first task. A choice left out is the session's own, which the host fills in.
 */
function toOpenSessionWindowRequest({
  agent,
  model,
  effort,
  permission,
  prompt,
}: OpenSessionWindowInput): OpenSessionWindowRequest {
  if (agent === undefined || agent === 'shell') return {};
  return {
    agent,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(permission ? { permission } : {}),
    // A task of only whitespace is no task: the API would refuse it.
    ...(prompt?.trim() ? { prompt } : {}),
  };
}

export function toCreateSessionRequest(input: CreateSessionInput): CreateSessionRequest {
  const launch = input.launch
    ? {
        ...(input.launch.model ? { model: input.launch.model } : {}),
        ...(input.launch.permission ? { permission: input.launch.permission } : {}),
        ...(input.launch.effort ? { effort: input.launch.effort } : {}),
      }
    : undefined;

  return {
    hostId: input.hostId,
    agent: input.agent,
    ...(input.folder !== undefined
      ? { folder: input.folder }
      : {
          checkouts: input.checkouts,
          ...(input.cwdGithubRepoId !== undefined
            ? { cwdGithubRepoId: input.cwdGithubRepoId }
            : {}),
          ...(input.cloud ? { cloud: true } : {}),
          ...(input.codexEnvironment ? { codexEnvironment: input.codexEnvironment } : {}),
          ...(input.teleport ? { teleport: input.teleport } : {}),
        }),
    ...(launch && Object.keys(launch).length ? { launch } : {}),
    ...(input.prompt ? { prompt: input.prompt } : {}),
    ...(input.attachmentIds?.length ? { attachmentIds: input.attachmentIds } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.projectId ? { projectId: input.projectId } : {}),
  };
}

@injectable()
export class SessionsRepository {
  /**
   * The live set: every session in the workspace that is not closed
   * (resolved), whatever the endpoint's page size. It is bounded by what is
   * running, and the sidebar groups, searches and filters it whole in the
   * browser, so a page would be a list that silently ends.
   *
   * Closed sessions are left out on the API (`resolved=false`): they pile up
   * with every session closed, so walking them made each read of the list
   * several requests (five at 499 sessions with 20 open), on every refetch
   * the workspace stream asks for. They are read a page at a time instead
   * ({@link findClosedPage}).
   *
   * The list is walked **by cursor**, at the largest page the API allows, until
   * `meta.nextCursor` is null: no page pays for an offset or a count, and a
   * session whose activity moves it up the list mid-walk is never read twice.
   */
  findAll(): Promise<SessionEntity[]> {
    return callApi(SessionsErrors.FETCH_LIST_FAILED, async (api) => {
      const sessions: SessionEntity[] = [];
      let cursor: string | undefined;
      for (;;) {
        const data = await api.body(
          heyApiSdk.findSessions({
            query: {
              limit: PAGINATION.MAX_LIMIT,
              resolved: 'false',
              ...(cursor ? { cursor } : {}),
            },
          }),
          (body) => Array.isArray(body.data),
        );
        sessions.push(...data.data.map(toEntity));
        const next = data.meta.nextCursor;
        // A cursor the walk already sent would loop for ever; stop instead.
        if (!next || next === cursor) return sessions;
        cursor = next;
      }
    });
  }

  /**
   * One page of the closed sessions, last activity first, narrowed to `q`
   * when it is set (name, project name or repository, as the API matches
   * it). Without `cursor` it is the first page, which the API counts; with
   * one, the page after the one that issued it, uncounted.
   */
  findClosedPage(filter: {
    q?: string;
    unassigned?: boolean;
    cursor?: string;
  }): Promise<ClosedSessionsPage> {
    return callApi(SessionsErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findSessions({
          query: {
            limit: CONSUMER_CONFIG.sessions.closedPageSize,
            resolved: 'true',
            ...(filter.q ? { q: searchableQuery(filter.q) } : {}),
            ...(filter.q && filter.unassigned ? { unassigned: 'true' as const } : {}),
            ...(filter.cursor ? { cursor: filter.cursor } : {}),
          },
        }),
        (body) => Array.isArray(body.data),
      );
      return {
        items: data.data.map(toEntity),
        total: typeof data.meta.total === 'number' ? data.meta.total : null,
        nextCursor: data.meta.nextCursor ?? null,
      };
    });
  }

  /**
   * The failure keeps the response's status, as every call here does, and this
   * read leans on it: `isSessionNotFound` tells a 404 from a read worth retrying.
   */
  findById(id: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.FETCH_ONE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findSession({ path: { id } }));
      return toEntity(data);
    });
  }

  /**
   * The `Idempotency-Key` is not optional in practice: a session is
   * directories, a git checkout and a process on somebody's machine, and a
   * retry after a lost response must hand back the session already created
   * instead of building a second worktree and a second branch. The key is the
   * caller's to mint (`CreateSessionVariables`).
   */
  create(input: CreateSessionInput, idempotencyKey: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.CREATE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.createSession({
          body: toCreateSessionRequest(input),
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
      );
      return toEntity(data);
    });
  }

  /** A session in a vendor's cloud: the vendor is asked first, and refuses in its own words. */
  startCloud(input: StartCloudSessionInput, idempotencyKey: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.START_CLOUD_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.startCloudSession({
          body: toStartCloudSessionRequest(input),
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
      );
      return toEntity(data);
    });
  }

  /**
   * Asks the host to clone or fetch the draft's repository and make a spare
   * worktree, so the create that follows does not wait on git. Answers the
   * hints only: whether the host was told.
   */
  prepare(input: PrepareSessionInput): Promise<string[]> {
    return callApi(SessionsErrors.PREPARE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.prepareSession({ body: input }));
      return data.hints;
    });
  }

  /**
   * The start of the session's log, up to the entry that says how the start
   * ended, parsed against the schema the runner writes. It walks the log's
   * pages rather than trusting one to hold it: a start is a handful of entries
   * today, and a namer event or a retry is how that stops being true.
   */
  findStartLog(id: string): Promise<SessionStartEntry[]> {
    return callApi(SessionsErrors.FETCH_EVENTS_FAILED, async (api) => {
      const entries: SessionStartEntry[] = [];
      let afterSeq: number | undefined;
      for (let page = 0; page < CONSUMER_CONFIG.sessions.maxStartLogPages; page += 1) {
        const data = await api.body(
          heyApiSdk.findSessionEvents({
            path: { id },
            query: { limit: CONSUMER_CONFIG.sessions.startLogPageSize, afterSeq },
          }),
          (body) => Array.isArray(body.data),
        );
        for (const raw of data.data) {
          const entry = toStartEntry(raw);
          if (!entry) continue;
          entries.push(entry);
          if (settlesStart(entry)) return entries;
        }
        if (data.nextSeq === null || data.nextSeq === undefined) return entries;
        afterSeq = data.nextSeq;
      }
      return entries;
    });
  }

  /** Display only: the slug, the directory and the branch never change. */
  rename(id: string, name: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.RENAME_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.renameSession({ path: { id }, body: { name } }));
      return toEntity(data);
    });
  }

  /** Hidden from the sidebar, or shown again. Display only; the session runs the same. */
  setHidden(id: string, hidden: boolean): Promise<SessionEntity> {
    return callApi(SessionsErrors.VISIBILITY_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.setSessionVisibility({ path: { id }, body: { hidden } }),
      );
      return toEntity(data);
    });
  }

  /** The reader mutes the session, or unmutes it: never unattended for them while muted. */
  setMuted(id: string, muted: boolean): Promise<SessionEntity> {
    return callApi(SessionsErrors.MUTE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.setSessionMute({ path: { id }, body: { muted } }));
      return toEntity(data);
    });
  }

  /**
   * One drawing of the session's pane, its time per hour so far. `keepalive`
   * lets the request outlive the page, for the send as the tab goes away.
   */
  recordAttention(
    id: string,
    spanId: string,
    buckets: AttentionBucket[],
    keepalive = false,
  ): Promise<void> {
    return callApi(SessionsErrors.ATTENTION_FAILED, async (api) => {
      await api.result(
        heyApiSdk.recordSessionAttention({ path: { id, spanId }, body: { buckets }, keepalive }),
      );
    });
  }

  /** What the agent's last turn left, read: the session is no longer ready for review. */
  acknowledgeReport(id: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.REPORT_ACKNOWLEDGE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.acknowledgeSessionReport({ path: { id } }));
      return toEntity(data);
    });
  }

  /** To a project that holds the session's repository; nothing on the host moves. */
  move(id: string, projectId: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.MOVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.moveSession({ path: { id }, body: { projectId } }));
      return toEntity(data);
    });
  }

  /**
   * Answer what the session's agent waits on (`decision`), by its id: the API
   * types the keys into its terminal. An id that is no longer the pending one
   * is refused (`SESSIONS_032`), so an answer never lands on the next question.
   */
  answerDecision(id: string, answer: AnswerSessionDecisionDto): Promise<SessionEntity> {
    return callApi(SessionsErrors.ANSWER_DECISION_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.answerSessionDecision({ path: { id }, body: answer }));
      return toEntity(data);
    });
  }

  /**
   * Bring a stopped session's terminal back. The host recreates window 0 in the
   * worktrees the session already has and reopens the agent's own conversation,
   * so what comes back is the session as it was rather than a second one.
   */
  restart(id: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.RESTART_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.restartSession({ path: { id } }));
      return toEntity(data);
    });
  }

  /**
   * Try a failed start again: the host is sent the same create, with the same
   * first task, and the session is starting again.
   */
  retry(id: string): Promise<SessionEntity> {
    return callApi(SessionsErrors.RETRY_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.retrySession({ path: { id } }));
      return toEntity(data);
    });
  }

  /**
   * Close: the session stops, its worktree leaves the host, and the row stays
   * resolved so its directory name and branch are never reissued. Work that is
   * not pushed refuses the close unless the caller accepts losing it.
   *
   * A close the API took but could not hand to an offline host answers like
   * any other, with `host_offline` in its hints and the close owed on the row:
   * the API sends it again when the host reconnects.
   */
  close(id: string, acceptUnpushedWork = false): Promise<SessionEntity> {
    return callApi(SessionsErrors.CLOSE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.closeSession({
          path: { id },
          query: acceptUnpushedWork ? { acceptUnpushedWork } : undefined,
        }),
      );
      return toEntity(data);
    });
  }

  /**
   * A pass to open one window's terminal. Never cached and never retried on
   * its own: the ticket is single use and sixty seconds.
   */
  issueAttachTicket(
    id: string,
    window = 0,
    target: 'terminal' | 'device' = 'terminal',
  ): Promise<AttachTicket> {
    return callApi(SessionsErrors.ATTACH_TICKET_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.issueAttachTicket({
          path: { id },
          body: target === 'device' ? { window, target } : { window },
        }),
      );
      return toTicket(data);
    });
  }

  /** A Claude Code cloud session's chat: transcript lines from `from` on, and its replies. */
  findCloudChat(id: string, from: number | null): Promise<CloudChatPage> {
    return callApi(SessionsErrors.CLOUD_CHAT_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findCloudChat({ path: { id }, query: from === null ? {} : { from } }),
      );
      return {
        lines: data.lines,
        next: data.next,
        held: data.held,
        source: data.source,
        replies: data.replies.map((reply) => ({
          id: reply.id,
          text: reply.text,
          createdAt: new Date(reply.createdAt),
          collectedAt: reply.collectedAt ? new Date(reply.collectedAt) : null,
          deliveredVia: reply.deliveredVia ?? null,
        })),
      };
    });
  }

  /** A reply for a cloud session's agent, collected by its Stop hook when its turn ends. */
  sendCloudReply(id: string, text: string): Promise<void> {
    return callApi(SessionsErrors.CLOUD_REPLY_FAILED, async (api) => {
      await api.body(heyApiSdk.sendCloudReply({ path: { id }, body: { text } }));
    });
  }

  /**
   * A key for a workspace's Claude Code cloud sessions to send their chat
   * with: a personal token with `cloud-chat:write` alone (the hook's two
   * endpoints, nothing else of a session), pinned to the workspace, for 90
   * days. The secret is answered once, here.
   */
  createCloudChatKey(organizationId: string): Promise<string> {
    return callApi(SessionsErrors.CLOUD_KEY_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.createApiToken({
          body: {
            name: 'Claude Code cloud chat',
            scopes: ['cloud-chat:write'],
            organizationIds: [organizationId],
            expiresInDays: 90,
          },
        }),
      );
      return data.token;
    });
  }

  /** The ports the session listens on, as its host lists them now. */
  findPorts(id: string): Promise<SessionPorts> {
    return callApi(SessionsErrors.PORTS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findSessionPorts({ path: { id } }));
      return {
        state: data.state,
        ports: data.ports.map((port) => ({ port: port.port, process: port.process ?? null })),
      };
    });
  }

  /** The session's terminal windows, as its host lists them now. */
  listWindows(id: string): Promise<SessionWindows> {
    return callApi(SessionsErrors.WINDOWS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findSessionWindows({ path: { id } }));
      return { state: data.state, windows: data.windows.map(toWindow) };
    });
  }

  /**
   * Opens a window in the session's worktree, a plain shell or with `agent`
   * that coding agent started in it: the window it made, and every window
   * after. `shell` is the plain shell, sent as no agent at all, and how an
   * agent starts is sent only with one.
   */
  openWindow(id: string, input: OpenSessionWindowInput = {}): Promise<OpenedSessionWindow> {
    return callApi(SessionsErrors.WINDOW_OPEN_FAILED, async (api) => {
      const body = toOpenSessionWindowRequest(input);
      const data = await api.body(heyApiSdk.openSessionWindow({ path: { id }, body }));
      return { window: toWindow(data.window), windows: data.windows.map(toWindow) };
    });
  }

  /** Closes one of the session's shells: the windows left. Window 0, the agent, is refused. */
  closeWindow(id: string, window: number): Promise<SessionWindow[]> {
    return callApi(SessionsErrors.WINDOW_CLOSE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.closeSessionWindow({ path: { id, window } }));
      return data.windows.map(toWindow);
    });
  }

  /**
   * Where one of the session's ports opens: framed by the Browser tab
   * (`embed`) or in a tab of its own. Never cached: the ticket is single use.
   */
  openPreview(
    id: string,
    preview: { port: number; path?: string; embed: boolean },
  ): Promise<SessionPreview> {
    return callApi(SessionsErrors.PREVIEW_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.issueSessionPreview({ path: { id }, body: preview }));
      return { url: data.url, expiresAt: new Date(data.expiresAt) };
    });
  }

  /** How a session is shared, or `null` when it is not. */
  findShare(id: string): Promise<SessionShare | null> {
    return callApi(SessionsErrors.SHARE_LOAD_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findSessionShare({ path: { id } }));
      return data.share ? toShare(data.share) : null;
    });
  }

  /** Share a session, or replace how it is shared; its address stays. */
  putShare(id: string, input: PutSessionShareDto): Promise<SessionShare> {
    return callApi(SessionsErrors.SHARE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.putSessionShare({ path: { id }, body: input }));
      return toShare(data);
    });
  }

  /** The people a `people` share names, nothing else changed. */
  setSharePeople(id: string, people: string[]): Promise<SessionShare> {
    return callApi(SessionsErrors.UPDATE_SHARE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.setSessionSharePeople({ path: { id }, body: { people } }),
      );
      return toShare(data);
    });
  }

  stopShare(id: string): Promise<void> {
    return callApi(SessionsErrors.UPDATE_SHARE_FAILED, async (api) => {
      await api.result(heyApiSdk.stopSessionShare({ path: { id } }));
    });
  }

  /** What a share's address opens for whoever is signed in. */
  findSharedSession(slug: string): Promise<SharedSession> {
    return callApi(SessionsErrors.SHARED_SESSION_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findSharedSession({ body: { slug } }));
      return {
        name: data.name,
        state: data.state,
        access: data.access,
        sharedBy: data.sharedBy ?? null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      };
    });
  }

  /** A ticket through a share link: never cached, never retried on its own. */
  issueSharedAttachTicket(slug: string): Promise<AttachTicket> {
    return callApi(SessionsErrors.ATTACH_TICKET_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.issueSharedAttachTicket({ body: { slug } }));
      return toTicket(data);
    });
  }

  /**
   * A file (an image, a PDF, text) for a session that does not exist yet:
   * kept briefly by the API for the `create` that names its id in `attachmentIds`. A file over the cap
   * is refused here, before it is sent; the API judges the type by the bytes.
   */
  uploadAttachment(file: Blob): Promise<SessionAttachment> {
    return callApi(SessionsErrors.UPLOAD_ATTACHMENT_FAILED, async (api) => {
      if (file.size > SESSION_FILE_MAX_BYTES) throw new AppError(SessionsErrors.FILE_TOO_LARGE);
      const data = await api.body(heyApiSdk.uploadSessionAttachment({ body: { file: file } }));
      return { id: data.id, mediaType: data.mediaType, size: data.size };
    });
  }

  /**
   * A file for one window's prompt. The agent reads its host's clipboard,
   * not the browser's, so the file goes to the host and the runner pastes
   * its path in. A file over the cap is refused here, before it is sent; the
   * API judges the type by the bytes and answers an unreachable host as an
   * error, so a resolved call means the host has it.
   */
  pasteFile(id: string, file: Blob, window = 0): Promise<void> {
    return callApi(SessionsErrors.PASTE_FILE_FAILED, async (api) => {
      if (file.size > SESSION_FILE_MAX_BYTES) throw new AppError(SessionsErrors.FILE_TOO_LARGE);
      await api.result(heyApiSdk.pasteSessionImage({ path: { id }, body: { file: file, window } }));
    });
  }
}

/** A window off the wire, copied so the generated DTO type stays at this boundary. */
function toWindow(window: SessionTerminalWindowDto): SessionWindow {
  return {
    index: window.index,
    name: window.name,
    agent: window.agent,
    ...(window.agentMissing
      ? {
          agentMissing:
            window.agentMissing.install !== undefined
              ? { install: window.agentMissing.install }
              : {},
        }
      : {}),
  };
}

/**
 * A search the API takes: trimmed, and cut to its `SESSIONS_QUERY_MAX` UTF-16
 * units on a code point, so a long paste is still a search rather than a 400
 * that Try again can never get past, and no emoji is split in half.
 */
function searchableQuery(text: string): string {
  let kept = '';
  for (const point of text.trim()) {
    if (kept.length + point.length > SESSIONS_QUERY_MAX) break;
    kept += point;
  }
  return kept;
}
