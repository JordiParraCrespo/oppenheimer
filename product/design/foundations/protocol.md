# Protocol

This note owns the wire. Anything about frames, messages, hints or which
call rides which socket is decided here; `../runner/runner.md` and `../runner/runner-install-and-update.md` describe what the
runner does with it and point back.

## Decided

### Parties and sockets

- Three parties: browser, control plane, runner. The runner dials out;
  the browser never reaches the runner directly in the MVP (the direct
  tailnet path is later). **Superseded 2026-10-11 by 22**: an attachment
  may move to a WebRTC data channel from browser to runner once it is up,
  signalled over the two sockets below, and falls back to them; the relay
  still admits every attachment.
- **Two sockets, two shapes**, and that is deliberate rather than a
  temporary inconsistency:
  - **the runner link**, one per host, multiplexed, because a host with
    twelve sessions should not hold twelve sockets through the relay;
  - **the browser attach socket**, one per attachment, unmultiplexed,
    because the browser already has one socket per pane and a header on
    every PTY read would buy nothing.
- **The link is not the only outbound connection.** Registration and
  release manifests are ordinary HTTPS (below). "No inbound ports" is
  the property that matters; "one socket" was a slogan.

### Framing

- PTY bytes travel as binary WebSocket frames, one frame per PTY read,
  no JSON wrapping and no base64. Control messages are JSON text frames
  on the same socket.
- On the runner link a binary frame is a **4-byte big-endian attachment
  id** followed by the bytes.
- An **attachment** is one PTY on one window for one browser
  connection. It is the unit of streaming, of flow control and of
  resize, and it is what the id names. A session has windows; a window
  may have several attachments at once (a laptop and a phone watching
  the same pane), and each gets its own id. Session ids and window
  indices never appear in a binary frame.
- The control plane allocates attachment ids per link and frees them on
  detach.
- **No frame on the link is larger than 512 KiB**, text or binary, in
  either direction: `LINK_MAX_FRAME_BYTES` in
  `packages/shared/src/protocol/link.ts`, from which the runner's
  `MaxFrameBytes` is generated. The control plane closes a runner that
  sends a bigger one with 1009 before buffering it (`ws`'s
  `maxPayload`); the runner reads no bigger one and refuses to send one
  rather than lose the link over it. A PTY frame is at most 32 KiB plus
  its header, so the one message that can approach the cap is the
  session list in `hello` and `heartbeat`, which the runner fits to it
  (below).

### Authentication

- The runner authenticates once with a registration token, then signs a
  short-lived JWT **per dial** — not per boot; a reconnect after a
  dropped link mints a new one. EdDSA over the host's Ed25519 key,
  five-minute expiry, `aud` the control plane's URL, and a `jti` the
  control plane may replay-check.
- The runner pins the control plane's key fingerprint, received at
  registration, and refuses any other (F6).
- EdDSA is a **new verifier on the control plane**: `packages/go/auth`
  ships HS256 service tokens today and the API verifies its own
  sessions. Where that verifier lives and what it checks is `control-plane.md`.
- Job payloads carrying secrets are encrypted to the runner's public
  key (F7). Attach tickets are single-use and seconds-lived (F1).
- **Identity is not permission.** The boot assertion says *which* host is
  dialling, and an unpaired host still produces a valid one, because its
  own uninstall must be able to sign. An unpaired host does not get a link:
  the handshake refuses it, and a link that is open when its host is
  unpaired is closed rather than hinted. Unpaired is terminal — the runner
  stops dialling — so the handshake's refusal must be distinguishable from
  the same status coming from a proxy. The codes and the header are
  `RUNNER_LINK_CLOSE_CODES`.

### What rides the link

- `session.create | attach | input | image | resize | detach |
  window.open | window.close | stop | close | restart`. `stop` ends the agent and the
  tmux session and keeps every checkout (`../runner/runner.md` §5, "Stop is not close");
  `detach` frees an attachment the browser let go of. `input` is the
  control plane's own path for a window nobody is watching (the
  composer's line on a session with no pane open); an attached browser's
  keystrokes are **not** it — they are binary frames on the attach socket,
  copied onto the link as binary frames under the attachment id, the
  same layout as the PTY output the other way. `image` asks the runner to
  put a picture into a window's prompt, because an agent reads its host's
  clipboard and never the browser's (`../console/screens.md`). **The frame carries no bytes**:
  control frames stay small, and one paste must not queue ahead of every
  pane on the host. The control plane parks the image under the command
  id and the runner pulls it once over HTTPS with its own assertion
  (`GET /hosts/self/images/{commandId}`); what counts as a file a session
  takes is one table in `packages/shared/src/protocol/session-file.ts`
  that the runner's copy is generated from. It is sent only to a runner
  whose `hello` names the `session.image` capability, so an older runner is
  refused up front rather than sent a frame it ignores. Since 2026-10-04
  the frame may carry a PDF or UTF-8 text as well as a picture (the names
  `image`, `images` and `imageId` stay, so runners of either age parse it),
  and those types go only to a runner whose `hello` also names
  `session.files`.
- **`welcome`** is the control plane's answer to `hello`: the protocol
  version the two will speak and the fingerprint of the control plane's
  signing key, which the runner compares against the one it pinned at
  registration and refuses on mismatch (F6). A runner below
  `min_supported` never sees one — it gets the `update_required` hint.
- **`command.failed`** is the runner's only reply to a command, and only
  for a failure to carry it out (`commandId`, a catalog code, a detail).
  Success is never reported this way: a created session says so with
  `session.started` in its log, an attachment says so with its first
  frame. **`attachment.closed`** is the runner freeing an id whose PTY
  ended on its own.
- **`session.windows` answers the window commands** (since 2026-11-16, `../console/side-pane.md`):
  a runner whose `hello` names `session.windows.list` answers
  `session.windows.list`, `window.open` and `window.close` with the
  session's windows as tmux holds them after the command (`{ index, name }`
  each, the snapshot's shape), under the command's id, and `opened` names
  the window an open made. That index is what the console's Terminal tab
  mints its attach ticket for, so without it a shell could be opened but
  never shown. Refusals stay `command.failed` (window 0 is the agent's and
  is `SESS_002`, a window the host does not hold `SESS_001`). The control
  plane waits for the answer like a folder listing and stores nothing: the
  host is the record of a session's windows. A runner without the
  capability is not sent window commands at all.
- **`session.changes` answers `session.changes.read`** (since 2026-11-25,
  `../console/session-tabs.md` §5): a runner whose `hello` names `session.changes.read` reads what
  the session's checkouts changed with git and answers under the command's
  id, one entry per checkout (its repository, checkout id, base branch, the
  commit it compared with) with every changed file: its status, its line
  counts and its unified diff. `scope: base` is everything since the branch
  left its base (where it meets `origin/<base>`), commits and edits not
  committed yet; `uncommitted` only the latter. Untracked files are listed,
  counted from the file, and one that is not a regular file inside the
  checkout is never read. While the store is still fetching the branch's
  history the base's tip stands in, and the checkout says `approximate`.
  The answer stays under the frame: 500 files a checkout (the rest
  counted), 64 KiB a patch and 256 KiB of patches a read, and a patch past
  a bound, or not read within 12s of the read reaching the runner, is left
  out whole, never cut, its counts kept; a read whose 12s ran out while it
  waited behind another is dropped unanswered, nobody waiting on it. An untracked file past the 500 is listed without
  being opened. Last, the answer is measured as it is encoded (JSON writes
  `<` as six bytes) and fitted to the frame: patches, then files, left out
  from the last checkout back, the files counted. Refusals are `command.failed` (`SESS_001`). The
  control plane waits 15s for it and stores nothing; a runner without the
  capability is never asked.
- **`session.window.open` may name a second agent** (since 2026-11-16):
  an optional `agent`, any catalog coding-agent id but `shell`, starts that
  agent in the new window, in the session's worktree. Structured like
  `session.create`'s launch, never argv: the open may carry the `model`,
  `effort` and `permission` picked for that agent (the launch's own fields
  and bounds, meaningful only with `agent`), and each one it leaves out is
  the session's: its permission level always, its model and effort only when
  it is the session's own agent (a model names one CLI's). An effort the
  model does not offer is dropped, as at create. An optional `prompt`, the
  agent's first task with `session.create`'s bounds (`promptText`, 2 KB of
  UTF-8), rides as the CLI's trailing positional as window 0's does, and is
  never logged; there are no first-task files, no conversation id and no
  agent server. Those four fields came after the capability and need none: a
  runner from before them ignores them, launches with the session's fallback
  and starts the agent with no task. It names the window by the catalog id
  (`codex`), so listings say what runs there, and a launch that fails takes
  its window with it (`command.failed`). Window 0 stays the session's agent,
  the only one its state is read from. Only a runner whose `hello` names
  **`session.window.agent`** is sent the field: an older one would open a
  plain shell and ignore it, so the control plane refuses such an open
  (`SESSIONS_060`) before asking the host.
- **`session.started` means the session has a terminal, not that its agent
  is up.** The host builds the tmux session *before* it clones, so the pane
  is there about thirty milliseconds in and the clone, the worktree and the
  agent follow it. The checkouts it reports are therefore true before they
  are on disk: the worktree's path is known from the start. An attach is
  served from here on. The `agent` step of `session.step` is what says the
  agent was launched, and a console that watched the start keeps its steps
  on screen until then (`../console/screens.md`), so the reader sees the agent and never a shell
  waiting on a clone.
- **`session.attach` may be read-only** (`readOnly: true`, `../sessions/session-share-links.md`): the host
  attaches tmux with `-f read-only,ignore-size` and drops the attachment's
  keystroke frames. The relay drops them first, so a runner that predates
  the field is still read-only to a watcher. Absent is a writer.
- **`attachment.history` reads an attachment's scrollback**
  (`../sessions/session-share-links.md`): up to
  5,000 lines above the screen and the screen, as `capture-pane -e` gives
  them, answered with one `attachment.history.page` whose text keeps its
  last 384 KiB from a line. It only reads the pane, so a watcher scrolls
  back without putting the pane in copy mode for everyone. Capability
  `attachment.history`; the attach socket's side is `history.ask` and
  `history`, and `attached` says `history: true` only when the host names
  it, so a browser never waits on a page an older runner will not send.
- **`session.attach` is served while a create is still running.** It needs
  the session's tmux name and nothing else, and that exists from
  `session.started`; the host makes the attach wait for the pane rather than
  refusing it or queueing it behind the clone. Every other command for that
  session still waits for the create to land, so a `session.stop` sent
  during a create is answered after it, not during.
- **`session.create` carries the launch**, because how a session is
  started is part of what the runner is being asked to start. Beyond the
  checkouts: `agent`, one of the catalog's ids (`CODING_AGENT_IDS`,
  `shell` among them for the blank terminal); `launch`
  (`{ model?, permission?, effort? }`); `prompt` (the person's first task,
  optional); `images` (up to five `{ imageId, mediaType }` attached to
  that task, only with a `prompt`, each once — a PDF or text only for a
  runner that named `session.files`); and the slugs and
  checkouts the directory layout needs. Like `session.image`, `images`
  carries no bytes: the runner pulls each with
  `GET /hosts/self/images/{imageId}` before it starts the agent. It is
  sent only to a runner whose `hello` names `session.create.images`
  (2026-09-28): one that predates it would drop the field and launch the
  task without the pictures it talks about. How the images got there is
  the control plane's (`control-plane.md`).
  `gitAuthor` (2026-12-17, optional) is who the session's commits are by:
  `{ name, email? }`, the session creator's name and their e-mail only
  once it is verified. The runner sets git's author and committer from it
  on the session's environment (`GIT_AUTHOR_*`, `GIT_COMMITTER_*`), and a
  child session takes its parent's, so on a machine several accounts paired
  each account's work is signed as that account
  (`accounts.md` §7.3); with no verified e-mail the runner sets the address
  empty rather than leave the machine's, which can be another account's.
  Absent, the machine's own git configuration signs it, as before; a runner that predates the field ignores it, so it needs
  no capability.
  `permission` is present exactly when the agent has approvals: the
  control plane fills an absent level in as `ask` for every such agent
  and records none for one without, so the blank terminal is sent no
  level rather than whatever the composer last held.
  `effort` is a level name from `SESSION_EFFORTS`, the union of every
  name any CLI here takes, and is legal only where the session's
  **model** offers it (`CODING_AGENTS[agent].models[].effort`); absent
  means the CLI's own default. A level the model does not offer is never
  forwarded: the control plane records none (`control-plane.md`) and the runner, reading
  the same catalog, drops one it is sent (`../runner/runner.md` §5). The union is a
  vocabulary, not a scale — which names a launch may carry, and their
  order, are the model's (changed 2026-09-29: it was five product stops
  every agent mapped onto its own flag).

  **No project travels** (2026-09-26). The slugs are the workspace's
  and the session's, the directory is `workspaces/<org>/sessions/<slug>`
  and `branch` is the session's own (`oppenheimer/<slug>`, or the name
  its checkouts already recorded), so a session moved to another project
  sends the same frame. `projectSlug` was dropped from the message; the
  runner never read it, and a JSON field a runner does not know is
  ignored, so no version bump. A project puts nothing on the wire. If it
  ever does (instructions for the agent were proposed and left out on
  2026-09-26), that arrives as a field a runner advertises it takes, the
  way `session.image` is capability-gated, never as an optional field an
  older runner silently drops.

  **`hello.capabilities` is open-ended** (since 2026-10-04). It was a closed
  enum, so a runner naming a capability its control plane had never heard
  of (a rollback, a runner released first) failed the whole hello and
  redialled forever. It is a list of strings now, and the control plane
  keeps the ones it knows (`knownCapabilities`). A control plane that
  predates this still refuses an unknown name, so the release that adds
  `session.files` ships the control plane before the runner offers it.

  **A new catalog agent does not move the protocol version.** A runner
  probes the command of every agent it can launch (`../runner/runner.md` §10), so its last
  inventory says which `agent` values it knows. The control plane sends
  `session.create` only for one of those: a runner built before an agent
  would refuse it as unknown, so the request is refused at create
  (`SESSIONS_011`, update the runner) rather than recorded and then
  failed by the host. Before a host's first inventory nothing is known,
  and the session goes through.

  `launch` is **structured, not argv**. The control plane sends what the
  person chose in the composer's foot row and the host maps it to its own
  flags, reading the same catalog entry it already reads for `command`
  (`packages/shared/src/agents/catalog.ts`; what the runner does with it
  is `../runner/runner.md` §5). Argv on the wire would put one CLI's spelling in a message
  every agent shares, and would make a flag change a protocol change.

  It **replaces** the bare `model` this message carried while a model was
  the only launch option there was. One shape, not both: the three travel
  together, and the fold keeps them on the session so a restart
  reproduces the launch (`control-plane.md`).

  `prompt` rides the create rather than arriving as a `session.input`
  after `session.started`, and that is the whole reason it is a launch
  field: input needs the agent up, and "the agent is up" is a moment only
  the host can name. Appended to the launch argv, the task is there before
  the process starts and there is nothing to synchronise. A session
  created while its host is offline therefore keeps its task in the log
  and delivers it when the launch is finally dispatched.
- `host.preflight`, `host.update`
- `host.diagnose` — what is wrong with the host: the checks of `runner doctor`
  (`../runner/runner.md` §10), run on the live daemon and answered with
  `host.diagnosis`, a finding or more per check: its code, `ok`, `warn` or
  `fail`, a sentence, what to do and since when. The API sends it when a
  person opens Settings → Hosts and keeps nothing. Announced as a capability,
  so an older runner is not asked. The other accounts paired on the machine and
  their sessions are not named in the answer; what is wrong with the machine
  itself (its disk, a crash) is told to each.
- `repository.prepare` — get a repository ready on the host before any
  session asks for it: the store cloned or fetched and a spare worktree
  made at the base (`../runner/runner.md` §5). The console sends it through
  `POST /v1/sessions/prepare` the moment New session has a host and a
  repository, so the create that follows cuts its branch from a checkout
  that already exists. No session exists and nothing is recorded, so the
  token its git needs **travels with the command**, minted for that one
  repository and sealed to the host's key as `credentials.grant` seals
  one: a credential ask names a session. The runner holds it under
  `prepare:<commandId>` for that command's git and drops it when the
  command ends. Fire and forget; a runner whose `hello` does not name the
  `repository.prepare` capability is sent nothing, and the create does the
  work as before.
- `credentials.token` — the runner asks for the installation token for
  one session's repository; the control plane answers with
  `credentials.grant`, carrying the token sealed to the host's key and
  its expiry, and may push `credentials.revoke` to drop it early. It is
  on the link because the token is per session and the link is the only
  channel already authenticated per host; a second HTTPS path would need
  a second auth story for nothing. The grant is its own message rather
  than an optional field on the ask, so neither peer infers a direction
  from which fields happen to be present.
- `events.append` and `events.ack` — the runner sends a batch of one
  session's events, each with its own `<runId>:<n>` idempotency key, and
  the control plane acknowledges **by key**. A WebSocket cannot tell
  "persisted before the disconnect" from "never arrived", so the runner
  keeps a batch until an ack accounts for every key in it and resends
  otherwise; the append is `ON CONFLICT DO NOTHING` per row, which is
  what makes the resend free. It resends on every reconnect, after
  hello, and also on a link that stays up: a batch the link took but
  that has had no ack for **one minute** is sent again, together with
  every batch made after it, in order — sending only the overdue one
  would put it behind newer batches the control plane may not have
  either. The timeout is generous because a control plane whose
  database is behind stops reading the link, and a resend then only
  adds to the backlog. The log the batch lands in is `control-plane.md`'s; the
  wire that carries it is this note's. While a session starts, the
  runner logs `session.step`: its kind and `{ step, status, durationMs,
  download }` payload are `packages/shared/src/protocol/session-step.ts`,
  and the Go twin is generated from it. `download` marks the clone step
  of a repository the host has never held, which is a first download
  rather than a fetch. A failure is `session.failed`, not a step status.
  When a headless turn's agent exits, the runner logs `turn.ended`: its
  payload is `packages/shared/src/protocol/turn-event.ts` (Go twin
  generated), the exit code plus optional `agentSessionId`, `result`,
  `costUsd`, `permissionDenials`, `outputRef` and, since 2026-10-13
  (`../plan/plan-milestones-stats-accounts.md` §4), `model`, `inputTokens`, `outputTokens`, `cacheReadTokens` and
  `cacheWriteTokens`, read from Claude Code's result. The fields are
  additive and the control plane reads each by name, so an older peer on
  either side leaves them unmeasured (null), never zero.
  When a blocked agent waits on the person, the runner logs
  `agent.decision` with `{ decision }`, null once it cleared (since
  2026-10-27, 28 slice 4): a question (`AskUserQuestion`, by its
  `tool_use_id`) or a permission dialog (by a hash of its text). The payload
  is `packages/shared/src/schemas/session-decision.schema.ts`, Go twin
  generated, bounded to fit the 8 KB event cap. The answer goes back as
  plain `session.input` frames, one key each; nothing new is on the wire.
  When the agent tells the person a line (`runner sessions notify`, since
  2026-11-02), the runner logs `agent.notified` with `{ id, text }`
  (`packages/shared/src/schemas/session-notice.schema.ts`), the text at most
  500 bytes; the control plane keeps the latest on the session for the
  Inbox. Nothing new is on the wire for it either. When it asks to be
  woken by a pull request (`runner sessions watch-pr`), the runner logs
  `pull.watched` with `{ githubRepoId, number, watch }`
  (`packages/shared/src/schemas/session-wake.schema.ts`); the control plane
  types a line into the session when that pull request's checks finish, it
  is reviewed or commented on, or it merges. When it asks to be woken
  later (`runner sessions wake-in`), the runner logs `wake.requested` with
  `{ id, at, text }`, `at` in UTC; the control plane holds the wake and
  types the note back in when it is due. When it shares a file
  (`runner sessions send-file`, since 2026-11-03), a runner whose hello
  names `shared.preview` also logs `file.shared` with `{ id, name,
  mediaType, size, caption?, hasPreview }`
  (`packages/shared/src/schemas/session-shared-file.schema.ts`): what the
  file is, never its path on the host nor its bytes. The control plane
  keeps the last 20 on the session for bots (`design/sessions/agent-tools.md`
  §7).
- `fs.find` and `fs.found` — the folder picker's search by name
  (2026-11-08, `../sessions/session-places.md` §4): the control plane sends a
  `query` of two characters or more, and the runner walks under home and
  answers with at most 50 absolute paths, each with its branch when it is
  a repository, best first, and `truncated` when it stopped at its bounds
  or found more; or `command.failed` with `fs.list`'s codes for where it
  started. Sent only to a runner whose `hello` names `fs.find`, and waited
  on like `fs.list`, for 5 seconds.
- `shared.preview.get` and `shared.preview` — a bot showing a file a
  session's agent shared (2026-11-03): the control plane asks for the file
  by the session and the runner's id for it, and the runner answers with
  the JPEG preview it kept when the file was shared (`{ commandId,
  mediaType: 'image/jpeg', data }`, base64, under the 64 KB a shared entry
  is held to, so far below a frame), or `command.failed`: `SESS_001` the
  session is not on that host, `SESS_016` it has no shared file by that id,
  `SESS_017` the file has no preview. Sent only to a runner whose `hello`
  names `shared.preview`, and waited on like `fs.list`, for 5 seconds. The
  file itself never crosses: a preview is what the chat already showed.
- `transcript.read` and `transcript.page` — a page of a session's
  conversation for a reader with no browser attached (2026-11-05: a bot's
  `sessions_read`, `GET /v1/sessions/{id}/transcript`, `opp`,
  MCP; `design/sessions/agent-tools.md` §8). The control plane asks for the tail
  (no `conversation`) or the lines after `after` in the `conversation` a
  page named; the runner answers with the chat view's entries, the same
  compacted lines `attachment.chat` carries, `{ conversation, entries,
  from, next, atEnd, restarted?, dropped?, partial? }`, at most 200 entries
  and 256 KB, or `command.failed`: `SESS_001` the session is not on that
  host, `SESS_018` its agent keeps no transcript the runner reads
  (OpenCode's is behind its own server). The conversation is named by a
  digest of its file's path, never the path. A cursor for another
  conversation or not at a line's start is read from the start with
  `restarted`. Sent only to a runner whose `hello` names `transcript.read`,
  and waited on like `fs.list`, for 8 seconds. Nothing is kept by the
  control plane. Since 2026-11-28 a Claude Code text over the chat view's
  cut comes whole, in pieces across consecutive entries of its line, each
  piece after the first that entry's first block with `continues`, the byte
  of the text it starts at, and every piece but the last `truncated`; a
  control plane that does not join them reads each as a cut part.
- `host.exec` and `host.exec.result` — one program run for a bot
  (2026-11-07, `../bots/bots.md` §4.2, "Commands on a host"): `{ commandId,
  argv, cwd?, home, timeoutSeconds }`, argv run directly with no shell, in
  `cwd` or the bot's own folder `<workspaces>/bots/<home>`, at most 600
  seconds. The runner checks its own exec policy first and answers `{
  exitCode, timedOut, stdout, stderr, stdoutTruncated?, stderrTruncated?,
  cwd, durationMs }`, the last 32 KB of each stream, or `command.failed`:
  `EXEC_001` exec is off on this host, `EXEC_002` the program is not
  allowed, `EXEC_003` the folder is not usable, `EXEC_004` the program
  could not be started, `EXEC_005` the policy file cannot be read. Sent only
  to a runner whose `hello` names `host.exec`, and waited on for the run's
  timeout and 15 seconds more. A command runs the moment it arrives, never
  queued (a queued one would outlive that wait); past 8 at once on a host it
  is refused with `EXEC_004`. A `commandId` the runner ran recently (its
  last 256) is answered with that run's result rather than run again: the
  control plane reuses one, derived from the approval, when it retries an
  approved call.
- `terminal.drive` and `terminal.screen` — a bot driving a blank-terminal
  session (2026-11-08, `../bots/bots.md` §4.2, "Driving a terminal"): `{
  commandId, sessionId, window?, text?, keys?, waitFor?, waitSeconds,
  history? }`. The runner types `text` literally, presses each of `keys` by
  tmux name (the `TERMINAL_KEYS` list), waits until `waitFor` (RE2) matches a
  line of the screen or for `waitSeconds` (at most 60), and answers `{
  screen, matched, waitedMs }`, the last 32 KB of the visible screen plus up
  to 500 lines above it, or `command.failed`: `EXEC_006` the host's exec mode
  is not `full`, `EXEC_007` the session is not a blank terminal, `SESS_001`,
  `SESS_003`, `INVALID_PATTERN`. One lane per session, so drives of one
  terminal keep their order. Sent only to a runner whose `hello` names
  `terminal.drive`, and waited on for the drive's wait and 10 seconds more.
- `computer.act` and `computer.screen` — a bot using a host's screen, mouse
  and keyboard (2026-11-09, `../bots/bots.md` §4.2, "Using a computer"): `{
  commandId, action, x?, y?, toX?, toY?, scrollX?, scrollY?, text?, keys?,
  seconds? }`, where `action` is one of `screenshot`, `move`, `click`,
  `double_click`, `right_click`, `middle_click`, `drag`, `scroll`, `type`,
  `key`, `wait`. The runner does it, lets the screen settle, and answers `{
  image, width, height, display? }`: a base64 JPEG of the screen, its long
  edge at most 1,280 pixels and at most 256 KB, so it fits one frame.
  Coordinates are pixels of that image; the runner maps them onto the
  screen. Or `command.failed`: `COMPUTER_001` the host's `runner computer`
  switch is off, `COMPUTER_002` no screen it can use, `COMPUTER_003` the
  action does not fit, `COMPUTER_004` the screen could not be read or used,
  `COMPUTER_005` its setting cannot be read. One lane for the host, so
  actions keep their order, and a command id sent again (a retried approved
  call) is answered with the screen it left, not done twice. Sent only to a
  runner whose `hello` names `computer.use`, and waited on for the action's
  own wait and 60 seconds more.
- `browser.act` and `browser.page` — a bot driving a browser of its own on a
  host (2026-11-11, `../bots/bots.md` §4.2, "Using a browser"): `{ commandId,
  browser, action, url?, ref?, x?, y?, scrollY?, text?, keys?, seconds?,
  picture? }`, where `browser` names whose it is (one per bot) and `action`
  is one of `open`, `read`, `screenshot`, `click`, `type`, `key`, `scroll`,
  `back`, `wait`, `close`. The runner answers `{ url, title, elements?,
  moreElements?, text?, textTruncated?, image?, closed? }`: the visible
  things one can act on, at most 150, each `{ ref, role, name, value? }`
  with a ref good until the page changes; the page's text (its first 24 KB)
  on a `read`; and a base64 JPEG of the 1280 by 800 page when `picture` asked
  for one. Together they fit one frame. Or `command.failed`: `BROWSER_001`
  the host's `runner browser` switch is off, `BROWSER_002` no browser is
  installed, `BROWSER_003` the action does not fit (a ref the page no longer
  has, an address that is not http or https, an action before any `open`),
  `BROWSER_004` the browser or the page failed, `BROWSER_005` its setting
  cannot be read. One lane per browser, a retried command id answered with
  the page it left. Sent only to a runner whose `hello` names `browser.use`,
  and waited on for the action's own wait and 75 seconds more.
  Since 2026-11-29 (`../bots/bots.md` §4.2, "Signing in and submitting"), a
  runner whose `hello` also names `browser.verified` answers each page with
  `snapshot` (`p<n>`, a new one per answer) and marks a control that submits
  something consequential `consequential`, and takes `snapshot?`, `label?`,
  `details?` (at most 8) and `confirm?` on the act, and two more actions:
  `handoff` (the page answers `handedOff`) and `submit` (the page answers
  `submitted`: `confirmed` or `unconfirmed`). Its refusals add `BROWSER_006`
  a click or key that would press a consequential control, `BROWSER_007` a
  ref from another snapshot or whose control changed, or a submit whose
  page no longer shows its details (nothing done), `BROWSER_008` the person
  has the browser, `BROWSER_009` no screen for a handoff. The control plane
  sends `click`, `type`, `key`, `back`, `handoff` and `submit` only to such a
  runner (an older one would press a consequential control unchecked), and
  leaves `snapshot` off for any other, which still opens and reads.
- `host.settings.set` and `host.settings` — a bot changing what the host lets
  bots do when the person asked it to (2026-11-24, `../bots/bots.md` §4.2, "The
  host's switches"): `{ commandId, browser?, computer?, execMode?,
  execAllow? }`, `browser` and `computer` `on` or `off`, `execMode` `off`,
  `allowlist` or `full`, `execAllow` programs added to the allowlist. Only a
  field given changes. The runner writes the files `runner browser`,
  `runner computer` and `runner exec` write and answers `{ browser,
  computer, execMode, execAllow }`, what the host allows after it; or
  `command.failed` with `EXEC_008` (an entry that is not a program name or an
  absolute path), `EXEC_009` (an allowlist that would outgrow its 64 KB file)
  or the `*_005` of a file it cannot read or write. Every check runs before
  any file is written; a write that fails after another landed says in its
  detail what was already saved. One lane for the host. Sent only to a runner whose `hello` names
  `host.settings`, and waited on for 15 seconds.
- `attachment.credit` — the browser's consumed-byte credit, relayed to
  the runner so it resumes that attachment's PTY reads. Without it the
  window below is a one-way valve: a noisy pane stalls for good rather
  than briefly.
- `attachment.direct.offer`, `attachment.direct.answer`,
  `attachment.direct.refused` and `attachment.path` — the direct terminal
  path's signalling (`../runner/direct-terminal-path.md`, 2026-10-11): the browser's WebRTC offer for one
  attachment, forwarded by the relay; the runner's answer or refusal; and
  where each direction moved to the data channel, as a byte offset into
  that direction's stream (from the runner, its output; from the control
  plane, the browser's input). An offset, not a marker, because this
  link's writer sends control frames ahead of queued PTY frames. Sent only
  to a runner whose `hello` names `attachment.direct`, and since 2026-10-31
  (`../runner/peer-to-peer-and-the-host-proof.md`) also `attachment.direct.proof`: the host signs its proof on the data
  channel itself, so no link message changed, and the relay's `attached`
  names the host (`direct.hostId`) for the browser to pin its key under.
  Credit and resize stay on the link whichever path the bytes take.
- **A host's desktop** (`desktop.open | opened | control | close`, the
  `desktop.stream` capability) is a port tunnel carrying RFB, designed in
  `research/device-streaming.md` ("A host's desktop"). Since 2026-11-24 the
  runner also sends **`desktop.pointer`**, `{ attachmentId, x, y, width,
  height }`: where the host's pointer is, in the host's own screen units on
  a screen `width` by `height` of them, at most about thirty a second and
  only when it moved, and never while the reader is in control. Apple's
  Screen Sharing neither paints its pointer into the framebuffer nor sends
  its position (the Cursor pseudo-encoding carries the shape only;
  PointerPos and the VMware cursor are never answered), so a reader who
  only watched saw no pointer at all. It is a link message rather than an
  RFB PointerPos rect the runner splices into the server's stream, because
  splicing needs the runner to find where each server message ends, which
  means parsing every encoding the server sends, and noVNC 1.7 has no
  PointerPos handler anyway. The relay forwards it to the browser as a
  `pointer` frame; the runner reads it on a Mac with CoreGraphics and sends
  none on Linux, whose servers can draw their own pointer, nor on a Mac with
  more than one display, whose framebuffer may span them in a layout the
  runner cannot see (a pointer in the wrong place is worse than none).
- Every command is idempotent by session id and command id, because a
  reconnect may redeliver. For `session.create` that means the session id
  is the key: a redelivered create either finds the session the first
  one made and reports `session.started` again, or — if the first ended
  without one — takes over what it left on disk (`../runner/runner.md` §5), and its own
  command id gets its own answer. A create is never refused because an
  earlier attempt for the same session got part of the way.
- A command the host stopped waiting for — the runner shutting down
  mid-create, say — fails with `GIT_005` (or its context's catalog code),
  never with the output of the tool it was running: that output was not
  the reason, and may be the tool saying it succeeded. `GIT_005` is not a
  verdict on the host; the next create for the session resumes from what
  is on disk.

### What does not ride the link

Three calls are ordinary outbound HTTPS, and each has a reason:

| Call | Why not the link |
|---|---|
| `POST /api/v1/hosts/register` | There is no link yet; this is what creates the identity that authenticates one |
| `DELETE /api/v1/hosts/self` | Uninstall runs with the daemon stopped; authenticated by the host's boot JWT as a bearer, and the host names itself by the token's subject |
| `GET <release base>/<channel>.json` and `.sig` | It must work when the link will not come up |

That last one is the escape hatch, and it is the reason the release
manifest is signed by an offline key rather than trusted because the
control plane said so: a runner the control plane refuses on protocol
grounds can still fetch, verify and install the version that fixes it
(`../runner/runner-install-and-update.md` §5).

### Hello, heartbeat and hints

- **Hello**, the first message after the upgrade: runner version, the
  protocol range it speaks, host facts, and a snapshot of every session
  it holds. The control plane reconciles against its own state rather
  than replaying a queue: an open session the hello leaves out is
  recorded **stopped**, so the console offers a restart rather than a
  terminal that will never attach, and one still starting is dispatched
  again (the create is idempotent by session id). A session whose close
  the host never answered is sent `session.close` again, held or not
  (the close is idempotent too: an unknown session answers
  `session.closed`).
- **The session list is fitted to the frame cap**, in `hello` and
  `heartbeat` alike, giving up a little more at each step: every
  snapshot as built; then every session **compacted** to its id, agent,
  state and age, with no windows and no optional fields (what
  reconciliation reads is the id); and only if that still does not fit,
  **truncated** to as many compact snapshots as fit, logged as an error
  on the runner. A truncated hello therefore gets the open sessions it
  left out recorded stopped, although tmux still runs them. No host comes near it — a compact snapshot is
  under 190 bytes, room for some 2,800 sessions — and the step exists so
  that one that does still has a link, where an over-cap hello would be
  closed with 1009 on every redial.
- **Heartbeat**, every 15 s: per-session state, host load, free disk on
  the workspaces filesystem, the versions of `git`, `tmux` and the
  agent, and the update channel.
- **Hints** may ride a heartbeat reply or the attach socket, and the
  vocabulary is closed: `update_available`, `update_required`,
  `blocked` with a retry-after (`../../research/lessons-from-grok-bot.md`). The
  attach socket may additionally say `host_offline`, for a session whose
  host has no link right now — said **on the socket**, after the ticket
  is redeemed, and never on the ticket itself: the issuer does not ask a
  dispatcher, so any hint it put on a ticket would be a guess about a
  link it cannot see, and whether the host is reachable is the relay's
  answer on the socket that tries. That kind is the attach socket's alone
  and is **not** a link hint: a runner connected enough to send a frame
  cannot coherently report itself offline. So the two sockets share three
  kinds and the attach socket has a fourth.
- A runner below the control plane's `min_supported` is refused at
  hello **with** `update_required` rather than dropped, and the
  supported window is N-2 minor versions (`control-plane.md`).
- **The link only grows within a protocol version** (2026-11-02). Every
  runner out there was built against the schema of the release it came
  from, so `packages/shared/protocol-schema/released.schema.json` keeps
  that schema as the last `runner-v*` release shipped it, and a spec in
  `packages/shared` fails on any change that would break one of those
  runners: a message type or property removed, a property newly required
  or no longer required, a type changed, an enum value removed, a bound
  tightened, a default or a link constant changed. The schema does not
  say which way a message travels, so the rules hold both peers to every
  message. Growing passes: a new message, a new optional field, a looser
  bound, a new enum value (the runner decodes enums as plain strings; a
  new value the control plane sends still needs gating on
  `hello.capabilities`). A real break is a `PROTOCOL_VERSION` bump on
  purpose. The snapshot is refreshed when a runner release is cut
  (`pnpm --filter @oppenheimer/shared protocol:release`), never to make
  the spec pass. The idea is herdr-core's `released.openrpc.json`.

### Flow control and reconnect

- The browser acks consumed bytes, the control plane relays the credit,
  and the runner pauses that attachment's PTY reads when its window
  (256 KB) is exhausted. A runaway build stalls its own pane, never the
  link.
- **PTY bytes are never dropped**, on either side of the link. A frame
  lost in the middle cuts an escape sequence in half and leaks its bytes
  from the credit window, which stalls the pane for good. The runner's
  PTY reader blocks while its attachment's queue is full (64 frames),
  and it counts bytes against the window only once they are queued. The
  control plane closes a runner link it cannot write to (8 MB buffered,
  close code 1013) rather than skipping a frame. That close sends every
  browser on the link through the ladder.
- **The runner's one writer sends frames in a fixed order**: every
  control frame first, then one PTY frame per attachment in turn. With
  one FIFO, a keystroke's echo would wait behind every other pane's
  queued output. Round-robin bounds that wait to one frame per busy
  attachment. A heartbeat that cannot be queued is skipped, not fatal.
  An attachment's `attachment.closed` is the exception (2026-11-29,
  #1181): it waits behind the frames that attachment already queued.
  The control plane forgets the attachment when it reads the close, so a
  close sent first dropped a tunnel's last frames and stalled a
  preview's download short of its end.
- **Liveness is WebSocket ping/pong, both ways, every 15 s.** The runner
  redials when a pong takes longer than 30 s, and the control plane
  terminates a link that has not answered the previous ping. A TCP
  connection that died without a close (a NAT timeout, a sleeping
  laptop) is otherwise invisible until a write happens to time out.
  The attach socket is pinged on the same interval and terminated the
  same way (2026-10-31), terminal and device alike; a browser answers a
  ping on its own, so the console sends nothing for it.
- **A browser's control frames are held to a rate per attachment**
  (2026-10-31). Every browser on a host shares its one link, and the
  link is closed at 8 MB buffered, so one tab sending `resize` or
  `credit` as fast as it can would take every pane on the host down. A
  behaving pane's frames go straight through; past a burst, credits are
  summed and resizes keep the last size until the budget refills. A
  credit is clamped to two windows, the most a merged sum can honestly
  owe. A read-only watcher's credit and resize still reach the runner:
  the window is per attachment, and `ignore-size` keeps a watcher's
  size off the window but tmux still draws the watcher's view at it.
- Reconnect ladder 0.5 s, 1, 2, 5, 10, 30 with jitter, and an epoch
  that the control plane allocates on every accepted link and hands over
  in `welcome`; frames and callbacks from an older epoch are dropped
  (`../../research/lessons-from-grok-bot.md`). The runner refuses a welcome
  whose epoch is not newer than its last one, so an epoch must rise
  across control-plane restarts too. Its floor is the control plane's
  clock in milliseconds, so the first epoch after a restart is already
  above every earlier one.

## Open questions

1. ~~Schema language for the shared package: JSON Schema with generated
   TypeScript and Go, or protobuf.~~ **Decided: Zod is the source.** The
   messages above live as Zod schemas in `packages/shared/src/protocol/`,
   which is what this repo already uses for DTOs, so the wire is not a
   second schema language to learn. JSON Schema is emitted from that
   union by `pnpm --filter @oppenheimer/shared generate` into
   `packages/shared/protocol-schema/protocol.schema.json` and committed,
   and the Go structs are generated from the artifact — one source, two
   languages, no hand-written twin. Protobuf was the alternative and buys
   little here: the control frames are small and infrequent, the bytes
   that matter are already raw binary frames, and a second toolchain is a
   cost on every contributor.
2. ~~One socket per session from the browser, or multiplexing?~~
   Decided above: one per attachment, unmultiplexed.
3. ~~Runner to control plane: one socket or one per session?~~ Decided
   above: one multiplexed link per host.
4. ~~Heartbeat interval and contents~~: decided above.
5. ~~Token rotation, pushed or pulled~~: decided above — pulled, on the
   link.
6. ~~Do the two sockets share one schema?~~ Decided above: they do not,
   and the hint vocabulary is the only thing they share.
7. ~~Whether the attach ticket carries the attachment id or the control
   plane assigns it on the upgrade.~~ **Decided: assigned on the upgrade**,
   by the relay, per link, once the ticket is redeemed and the session's
   host has a link — so a ticket that is never redeemed costs nothing, and
   the ticket carries no id, no hint and nothing the relay decides later
   (`control-plane.md`, "The relay, as built").
