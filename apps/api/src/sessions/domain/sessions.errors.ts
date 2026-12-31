import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

/**
 * The prefix is plural because the Go runner owns `SESS_00x` in the same
 * `apps/docs/docs/errors.md` and a code may only be claimed once.
 *
 * Nothing here says whether a session exists in another workspace, and nothing
 * says which of a checkout's two ids was the one GitHub refused: both answers
 * would turn a refusal into a way of reading rows the caller cannot see.
 */
export const SessionErrors = {
  /**
   * Also raised for a session that exists but sits in another workspace: the
   * scoped read cannot see it, and distinguishing the two would confirm the id.
   */
  NOT_FOUND: {
    code: 'SESSIONS_001',
    message: 'Session not found',
    httpStatus: 404,
  },
  NO_ACTIVE_ORGANIZATION: {
    code: 'SESSIONS_002',
    message: 'Sessions belong to an organization',
    httpStatus: 400,
  },
  CHECKOUT_NOT_FOUND: {
    code: 'SESSIONS_003',
    message: 'Checkout not found on this session',
    httpStatus: 404,
  },
  /**
   * A repository this session already holds. The directory name inside a session
   * is never reused, so the second checkout of one repository is a request that
   * cannot be satisfied rather than one that silently overwrites the first.
   */
  CHECKOUT_ALREADY_PRESENT: {
    code: 'SESSIONS_004',
    message: 'That repository is already checked out for this session',
    httpStatus: 409,
  },
  /**
   * Raised on more work for a session that has already been closed: a stop,
   * restart, rename, move, added checkout, terminal ticket or input. Closing is
   * final: the row is a tombstone that keeps its directory name and branch from
   * being reissued.
   */
  ALREADY_RESOLVED: {
    code: 'SESSIONS_005',
    message: 'That session is closed',
    httpStatus: 409,
  },
  /** The project a session was asked for is retired: nothing new is listed under it. */
  PROJECT_ARCHIVED: {
    code: 'SESSIONS_006',
    message: 'That project is archived',
    httpStatus: 409,
  },
  /**
   * Every directory name this repository can take inside this session is spent.
   * The three candidates are derived from the repository and a spent name is never
   * reissued, so the honest answer is a refusal: reusing one would put a fresh
   * agent in a retired agent's working directory.
   */
  CHECKOUT_NAMES_EXHAUSTED: {
    code: 'SESSIONS_007',
    message: 'That repository has used every directory name it can take here',
    httpStatus: 409,
  },
  /**
   * The attach ticket could not be claimed. A ticket is a single-use key in a
   * shared cache; a collision means the random id was already taken, which is a
   * server fault rather than a caller's.
   */
  ATTACH_TICKET_UNAVAILABLE: {
    code: 'SESSIONS_008',
    message: 'A terminal ticket could not be issued',
    httpStatus: 503,
  },
  /**
   * A repository added to a session that already checks out one. The runner
   * makes a worktree (and keeps a clone) per checkout, at create only: a create
   * takes up to `MAX_SESSION_CHECKOUTS`, capped by its schema, and the wire has
   * no frame that adds one to a running session, so a later add is refused
   * before a row is written rather than recorded and never made. The name
   * dates from when a session had one repository and a second was too many.
   */
  TOO_MANY_REPOSITORIES: {
    code: 'SESSIONS_010',
    message: 'A running session keeps the repositories it was created with',
    httpStatus: 409,
  },
  /**
   * An agent the host's runner was built without (`runnerRefusal`). Refused
   * before a row is written, rather than recorded and then failed by the host.
   */
  AGENT_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_011',
    message: "This host's runner cannot start that agent",
    httpStatus: 409,
  },
  /** An upload over `SESSION_FILE_MAX_BYTES`, refused by multer before it is buffered. */
  FILE_TOO_LARGE: {
    code: 'SESSIONS_012',
    message: 'That file is too large to give the session',
    httpStatus: 413,
  },
  /**
   * Bytes that are none of the types a session takes (the images, PDF, UTF-8
   * text that is not a script or markup), whatever their label or name.
   */
  UNSUPPORTED_FILE: {
    code: 'SESSIONS_013',
    message: 'That is not a file the session can take',
    httpStatus: 415,
  },
  /**
   * Input for a session whose tmux session is gone. Whatever it was would be
   * sent to a window that is not there, so it is refused before it is sent.
   */
  NOT_RUNNING: {
    code: 'SESSIONS_014',
    message: 'That session is stopped',
    httpStatus: 409,
  },
  /** A multipart request with no file part: nothing to judge. */
  FILE_MISSING: {
    code: 'SESSIONS_015',
    message: 'No file was attached',
    httpStatus: 400,
  },
  /**
   * The host holds no link right now: a paste into a session on it, or a
   * create carrying files for it. Neither is queued for a host that comes
   * back — the prompt moves on, and the files expire.
   */
  HOST_OFFLINE: {
    code: 'SESSIONS_016',
    message: 'The host is offline',
    httpStatus: 503,
    reported: false,
  },
  /**
   * The host is linked but its runner did not say it takes this file — pasted
   * into a session or attached to a first task: no files at all
   * (`session.image`, `session.create.images`), or images only, not PDF or
   * text (`session.files`). It predates them, and updating the runner is
   * what fixes it.
   */
  HOST_CANNOT_TAKE_FILE: {
    code: 'SESSIONS_017',
    message: 'The host cannot take that file until its runner is updated',
    httpStatus: 409,
  },
  /**
   * A create names an attachment that is not waiting for this person: it
   * expired, it was already used, or it was never theirs. The three are one
   * answer, so an id cannot be probed.
   */
  ATTACHMENT_NOT_FOUND: {
    code: 'SESSIONS_019',
    message: 'An attached file is no longer waiting',
    httpStatus: 410,
  },
  /**
   * One person already has as many uploads waiting as they may. Each is up to
   * 5 MB in the cache that also backs sign-in, so the cap is on what is held.
   */
  TOO_MANY_ATTACHMENTS: {
    code: 'SESSIONS_020',
    message: 'Too many files are waiting to be sent',
    httpStatus: 429,
  },
  /**
   * A share that opens nothing: the session was never shared at that
   * address, its owner stopped sharing it, it expired, or the session closed.
   * One answer for all of them, so a guest learns nothing from an address
   * that no longer works.
   */
  SHARE_NOT_FOUND: {
    code: 'SESSIONS_021',
    message: 'That session is not shared, or no longer',
    httpStatus: 404,
  },
  /** Opening a shared session needs an account, and nobody is signed in. */
  SHARE_SIGN_IN_REQUIRED: {
    code: 'SESSIONS_022',
    message: 'Sign in to open this shared session',
    httpStatus: 401,
  },
  /** Signed in, and not one of the people the share names (or the email is unverified). */
  SHARE_NOT_INVITED: {
    code: 'SESSIONS_023',
    message: 'This session is not shared with you',
    httpStatus: 403,
  },
  /**
   * A folder session for a host whose live runner did not say it takes one
   * (`session.folder`): it would refuse a create with no checkouts. Updating
   * the runner fixes it. An offline host is not refused: its next hello is
   * sent the session, and a runner that still cannot take it leaves it
   * starting.
   */
  FOLDER_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_025',
    message: "This host's runner cannot start a session in a folder",
    httpStatus: 409,
  },
  /** The folder picker asked a host whose runner does not list folders (`fs.list`). */
  FOLDERS_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_026',
    message: "This host's runner cannot list its folders",
    httpStatus: 409,
  },
  /** The folder picker asked a host that holds no link: nothing is cached to answer from. */
  FOLDERS_HOST_OFFLINE: {
    code: 'SESSIONS_027',
    message: 'The host is offline, so its folders cannot be listed',
    httpStatus: 503,
    reported: false,
  },
  /** The runner found nothing at that path (`FS_001`). */
  FOLDER_NOT_FOUND: {
    code: 'SESSIONS_028',
    message: 'That folder does not exist on the host',
    httpStatus: 404,
  },
  /** The path names a file, not a directory (`FS_002`). */
  NOT_A_FOLDER: {
    code: 'SESSIONS_029',
    message: 'That path is not a folder',
    httpStatus: 422,
  },
  /** The user the runner runs as may not read that folder (`FS_003`), or it failed otherwise. */
  FOLDER_NOT_READABLE: {
    code: 'SESSIONS_030',
    message: 'That folder cannot be read on the host',
    httpStatus: 403,
  },
  /** The runner did not answer the listing in time. */
  FOLDERS_TIMED_OUT: {
    code: 'SESSIONS_031',
    message: 'The host did not answer in time',
    httpStatus: 504,
    reported: false,
  },
  /**
   * An answer to a decision the session no longer waits on: somebody answered
   * it already (here or at the terminal), or the agent asked something else.
   * The answer names the decision it was for, so it never lands on another.
   */
  DECISION_STALE: {
    code: 'SESSIONS_032',
    message: 'That question was already answered or changed',
    httpStatus: 409,
  },
  /**
   * An answer that does not fit the pending decision: an option it does not
   * have, several picks for one choice, none at all, or answers for the
   * wrong number of questions.
   */
  DECISION_ANSWER_INVALID: {
    code: 'SESSIONS_033',
    message: 'That answer does not fit the question',
    httpStatus: 422,
  },
  /** The host holds no link, so the keys that answer a decision were not sent. */
  DECISION_HOST_OFFLINE: {
    code: 'SESSIONS_034',
    message: 'The host is offline, so the answer was not sent',
    httpStatus: 503,
    reported: false,
  },
  /** No preview domain (`PREVIEW_BASE_URL`): this deployment cannot serve a session's ports. */
  PREVIEWS_NOT_CONFIGURED: {
    code: 'SESSIONS_035',
    message: 'Previews are not configured on this server',
    httpStatus: 501,
  },
  /**
   * A follow-up prompt for an agent that is not waiting at its prompt: it is
   * still starting, at work, or blocked on a question or a permission dialog.
   * Typed now, the words would land in whatever it draws next.
   */
  AGENT_NOT_AT_PROMPT: {
    code: 'SESSIONS_036',
    message: 'The agent is not waiting for a prompt',
    httpStatus: 409,
  },
  /**
   * A cloud session for a host whose live runner did not name the capability
   * for its agent's cloud (`session.cloud`, `session.cloud.codex`): it would
   * open a terminal, or refuse the agent, instead of starting the task.
   */
  CLOUD_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_037',
    message: "This host's runner cannot start a session in the cloud",
    httpStatus: 409,
  },
  /**
   * A prompt, an answer or a file for a cloud session: it has no terminal on
   * its host to type into, and takes them at its vendor (claude.ai,
   * chatgpt.com/codex).
   */
  CLOUD_TAKES_NO_INPUT: {
    code: 'SESSIONS_038',
    message: "A cloud session takes input at its vendor's site, not here",
    httpStatus: 409,
  },
  /**
   * Something only a session a host started has — a terminal, a checkout, a
   * restart, a share, a prompt — asked of a cloud session the control plane
   * launched at its vendor (Cursor's), which is followed and answered there.
   */
  VENDOR_SESSION: {
    code: 'SESSIONS_039',
    message: 'That session runs at its vendor, not on a host',
    httpStatus: 409,
  },
  /**
   * A cloud session's task and the download links for its files do not fit
   * the 2 KB a first task may be: the links ride in the task, since the
   * cloud never sees the host the files would otherwise go to.
   */
  CLOUD_TASK_TOO_LONG: {
    code: 'SESSIONS_040',
    message: "The task is too long to carry its files' links",
    httpStatus: 400,
  },
  /**
   * A cloud session's file link that names nothing: it expired, or it was
   * never minted. One answer for both, so a link cannot be probed.
   */
  CLOUD_FILE_NOT_FOUND: {
    code: 'SESSIONS_041',
    message: 'That file link expired or never existed',
    httpStatus: 404,
  },
  TERMINAL_PATTERN_INVALID: {
    code: 'SESSIONS_042',
    message: 'That pattern cannot be watched',
    httpStatus: 422,
  },
  TERMINAL_WATCHES_FULL: {
    code: 'SESSIONS_043',
    message: 'The session already has as many terminal watches as it can hold',
    httpStatus: 409,
  },
  /**
   * Continuing a cloud session on a host (`teleport`) whose live runner did
   * not name `session.teleport`: it would drop the cloud session's id and
   * start an empty conversation instead.
   */
  TELEPORT_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_048',
    message: "This host's runner cannot continue a cloud session",
    httpStatus: 409,
  },
  /**
   * A transcript cursor this API did not mint, or one mangled on the way:
   * read from the start (no cursor) instead.
   */
  TRANSCRIPT_CURSOR_INVALID: {
    code: 'SESSIONS_049',
    message: 'That transcript cursor is not valid',
    httpStatus: 400,
  },
  /**
   * A follow-up to a cloud session at its vendor goes out on the key of the
   * person who launched it, and bills them: nobody else may send one.
   */
  CLOUD_FOLLOW_UP_NOT_LAUNCHER: {
    code: 'SESSIONS_050',
    message: 'Only the person who launched a cloud session can send it a follow-up',
    httpStatus: 403,
  },
  /**
   * A follow-up to a cloud session whose vendor call failed in a way that
   * may still have reached the vendor (a timeout, a dropped connection, a
   * 5xx): it may be running there. Check the session at its vendor before
   * sending it again; another follow-up is refused for a while meanwhile.
   */
  CLOUD_FOLLOW_UP_UNCONFIRMED: {
    code: 'SESSIONS_051',
    message: 'The cloud session’s vendor did not confirm the follow-up',
    httpStatus: 502,
  },
  /** A retry asked of a session whose start did not fail: only a failed start is tried again. */
  NOT_FAILED: {
    code: 'SESSIONS_052',
    message: 'Only a session whose start failed can be tried again',
    httpStatus: 409,
  },
  /**
   * A cloud session's hook named a Claude Code cloud session this workspace
   * did not launch, or the credential is not this workspace's: its chat is
   * kept only for sessions the console knows.
   */
  CLOUD_CHAT_SESSION_NOT_FOUND: {
    code: 'SESSIONS_053',
    message: 'No cloud session of this workspace has that id',
    httpStatus: 404,
  },
  /**
   * A reply, or a read of the chat, for a session whose conversation does
   * not come here: only a Claude Code cloud session sends its transcript and
   * collects replies.
   */
  NO_CLOUD_CHAT: {
    code: 'SESSIONS_054',
    message: 'This session has no cloud chat',
    httpStatus: 409,
  },
  /**
   * The Terminal tab opened or closed a shell on a host whose live runner did
   * not name `session.windows.list`: it would change the windows without
   * saying which, so the tab could not attach to the one it asked for.
   */
  WINDOWS_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_056',
    message: "This host's runner cannot open or close a session's terminals",
    httpStatus: 409,
  },
  /** Window 0 is the agent: it ends with the session, never as a tab. */
  WINDOW_IS_AGENT: {
    code: 'SESSIONS_057',
    message: "The agent's window cannot be closed; close the session instead",
    httpStatus: 409,
  },
  /** The session has no window with that index on its host (`SESS_001`): it was closed already. */
  WINDOW_NOT_FOUND: {
    code: 'SESSIONS_058',
    message: 'The session has no such terminal',
    httpStatus: 404,
  },
  /**
   * The host refused to open or close a terminal for any other reason (the
   * session is not running there, tmux failed); the runner's own code is
   * `upstreamCode`.
   */
  WINDOW_REFUSED: {
    code: 'SESSIONS_059',
    message: "The host refused to change the session's terminals",
    httpStatus: 409,
  },
  /**
   * An open that asks for a second coding agent, on a host whose live runner
   * did not name `session.window.agent`: it would open a plain shell and
   * ignore the agent, so it is refused before the host is asked.
   */
  WINDOW_AGENT_UNSUPPORTED_BY_RUNNER: {
    code: 'SESSIONS_060',
    message: "This host's runner cannot start a second agent in a session",
    httpStatus: 409,
  },
  /** The host has no live link, so its preferences can be neither read nor changed. */
  HOST_PREFERENCES_OFFLINE: {
    code: 'SESSIONS_061',
    message: 'The host is offline, so its settings cannot be read or changed',
    httpStatus: 503,
    reported: false,
  },
  /**
   * The host's runner predates `host.preferences`: it would drop the fields
   * and answer as if they were saved, so it is not asked. Updating the runner
   * fixes it.
   */
  HOST_PREFERENCES_UNSUPPORTED: {
    code: 'SESSIONS_062',
    message: "This host's runner is too old to take its settings from here",
    httpStatus: 409,
  },
  /** The host did not answer in time; nothing is known to have changed. */
  HOST_PREFERENCES_TIMED_OUT: {
    code: 'SESSIONS_063',
    message: 'The host did not answer in time',
    httpStatus: 504,
    reported: false,
  },
  /** The host refused the settings (a value it would not take, a file it could not write); its code is `upstreamCode`. */
  HOST_PREFERENCES_REFUSED: {
    code: 'SESSIONS_064',
    message: 'The host refused the settings',
    httpStatus: 422,
  },
  /**
   * A session's agent asked for a child below the deepest level a tree may
   * reach (`SESSION_CHILD_MAX_DEPTH`): a parent whose agents keep delegating
   * would otherwise fill the host one level at a time.
   */
  CHILD_TOO_DEEP: {
    code: 'SESSIONS_065',
    message: 'A session this deep may not start children',
    httpStatus: 409,
  },
  /** The parent already has `SESSION_CHILD_MAX_RUNNING` children running. */
  TOO_MANY_CHILDREN: {
    code: 'SESSIONS_066',
    message: 'This session already has as many children running as it may',
    httpStatus: 409,
  },
  /** A spawn failed for a reason that is not the agent's to fix; the API logged it. */
  CHILD_FAILED: {
    code: 'SESSIONS_067',
    message: 'The child session could not be started',
    httpStatus: 500,
  },
  /**
   * The session that asked for a child is stopped, or its owner left the
   * workspace: refused, so the host does not make the child on its own.
   */
  PARENT_NOT_RUNNING: {
    code: 'SESSIONS_068',
    message: 'The session that asked for a child is not running',
    httpStatus: 409,
  },
} as const satisfies Record<string, ErrorDefinition>;
