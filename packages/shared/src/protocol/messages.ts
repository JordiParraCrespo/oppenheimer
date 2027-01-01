import { z } from 'zod';
import {
  type HostCloudAgentId,
  isHostCloudAgent,
  SESSION_EFFORTS,
  SESSION_PERMISSIONS,
} from '../agents/catalog.js';
import { FIELD_BOUNDS, MODEL_ID_MAX } from '../schemas/primitives.js';
import {
  botComputerFileSchema,
  botComputerLookSchema,
  botComputerReadSchema,
  botComputerViewSchema,
  botHomeBackupSchema,
  botHomeSlug,
  botHomeWriteSchema,
  botHomeWrittenSchema,
  botJobEndedSchema,
  botToolCallSchema,
  botToolListedSchema,
  botToolListSchema,
  botToolResultSchema,
  botTurnEndedSchema,
  botTurnOutputSchema,
  botTurnSchema,
  botTurnStopSchema,
} from './bot-turn.js';
import { chatCommandSchema } from './chat-command.js';
import { chatImageRefSchema } from './chat-image.js';
import { cloudRepliedSchema, cloudReplySchema } from './cloud-reply.js';
import {
  desktopCloseSchema,
  desktopControlSchema,
  desktopOpenedSchema,
  desktopOpenSchema,
  desktopPointerSchema,
} from './desktop.js';
import {
  deviceAttachSchema,
  deviceDetachSchema,
  deviceInfoSchema,
  deviceInputSchema,
  deviceSelectSchema,
} from './devices.js';
import { wireInstant, wireStreamId, wireUuid } from './formats.js';
import { DETAIL_MAX_CHARS, REASON_MAX_CHARS } from './free-text.js';
import { hintSchema } from './hint.js';
import {
  HOST_DEVICE_SCREEN_WIDTH_MAX_CHARS,
  HOST_DEVICE_SCREEN_WIDTH_PATTERN,
  HOST_IDLE_STOP_MAX_CHARS,
  HOST_IDLE_STOP_PATTERN,
  HOST_PREFERENCE_NAMES,
  HOST_PREFERENCE_SWITCHES,
  HOST_RELEASE_CHANNELS,
} from './host-preferences.js';
import {
  ATTACHMENT_HISTORY_MAX_BYTES,
  ATTACHMENT_HISTORY_MAX_LINES,
  CHAT_BATCH_MAX_ENTRIES,
  CHAT_COMMANDS_MAX,
  CHAT_ENTRY_MAX_BYTES,
  CHAT_IMAGE_MAX_BYTES,
} from './link.js';
import {
  portCloseSchema,
  portListingSchema,
  portListSchema,
  portOpenedSchema,
  portOpenSchema,
} from './ports.js';
import {
  attachmentIdSchema,
  catalogCodeSchema,
  checkoutIdSchema,
  codexEnvironmentRefSchema,
  commandIdSchema,
  commitIdSchema,
  gitAuthorSchema,
  githubRepoIdSchema,
  gitRefSchema,
  HOST_ID_MAX_CHARS,
  hostFactsSchema,
  hostPathSchema,
  ICE_SERVER_URL_MAX_CHARS,
  ICE_SERVERS_MAX,
  launchOptionsSchema,
  promptTextSchema,
  protocolAgentSchema,
  protocolRangeSchema,
  SDP_MAX_CHARS,
  sessionIdSchema,
  sessionSnapshotSchema,
  sessionWindowSchema,
  TERMINAL_CELLS_MAX,
  windowAgentSchema,
  windowIndexSchema,
} from './primitives.js';
import { sessionChangesReadSchema, sessionChangesSchema } from './session-changes.js';
import {
  attachedFilesAreValid,
  SESSION_CREATE_MAX_FILES,
  SESSION_FILE_MEDIA_TYPES,
} from './session-file.js';
import { sharedPreviewGetSchema, sharedPreviewSchema } from './shared-files.js';
import {
  telegramAckSchema,
  telegramLinkSchema,
  telegramMessagesSchema,
  telegramSendSchema,
  telegramSentSchema,
  telegramStateSchema,
  telegramUnlinkSchema,
} from './telegram.js';
import { transcriptPageSchema, transcriptReadSchema } from './transcript.js';
import {
  whatsappAckSchema,
  whatsappChatsSchema,
  whatsappIdentitiesSchema,
  whatsappLinkSchema,
  whatsappMediaGetSchema,
  whatsappMediaSchema,
  whatsappMessagesSchema,
  whatsappReactSchema,
  whatsappSendSchema,
  whatsappSendVoiceSchema,
  whatsappSentSchema,
  whatsappStateSchema,
  whatsappUnlinkSchema,
} from './whatsapp.js';

/**
 * The runner link's message vocabulary, as Zod — one source of truth, with JSON
 * Schema emitted from it (`pnpm --filter @oppenheimer/shared generate`)
 * and the Go structs generated from that. Zod because it is what this repo
 * already uses for DTOs, so the wire is not a second schema language.
 *
 * Only **control messages** are here. PTY bytes travel as binary frames — one
 * frame per PTY read, a 4-byte big-endian attachment id and then the bytes, no
 * JSON wrapping and no base64 — and nothing in this file describes them.
 */

// runner → control plane, and the ack

/**
 * The most capabilities one `hello` may name. Far above what any runner names
 * today, on purpose: a runner that names more than the control plane allows
 * has its whole hello refused and never links, and 0.1.24 went offline on
 * every host with all its features on when `whatsapp.react` made 33 against a
 * cap of 32. Raise it well ahead of `RUNNER_CAPABILITIES`; never lower it.
 */
export const HELLO_CAPABILITIES_MAX = 256;

/** What a runner can name in `hello.capabilities`. */
export const RUNNER_CAPABILITIES = [
  'session.image',
  'session.create.images',
  /**
   * Takes every type in `SESSION_FILE_MEDIA_TYPES` (PDF, text), not only the
   * images: a runner without it is sent images alone, on paste and at launch.
   */
  'session.files',
  'repository.prepare',
  /**
   * Answers `attachment.direct.offer`: an attachment may move from the link to
   * a WebRTC data channel with the browser. Named only by a runner that drops a
   * read-only attachment's input itself.
   */
  'attachment.direct',
  /**
   * Proves itself on every direct channel before a byte crosses it: it signs
   * both DTLS fingerprints and the browser's nonce with its host key. The relay
   * invites a direct path only to a runner naming this beside
   * `attachment.direct`, because the console refuses a channel that is not
   * proved.
   */
  'attachment.direct.proof',
  /**
   * Takes a `session.create` with a `folder` instead of checkouts: a session in
   * a folder already on the host, nothing cloned and nothing written.
   */
  'session.folder',
  /** Answers `fs.list` with `fs.listing`: the folder picker's directories. */
  'fs.list',
  /** Answers `fs.find` with `fs.found`: the folder picker's search by name. */
  'fs.find',
  /**
   * Sends `attachment.chat` beside a coding agent session's PTY frames
   * (Claude Code, Codex, OpenCode, Grok): the agent's own transcript,
   * compacted, for the console's chat view (0.7). Each agent's is read into
   * the same lines, Claude Code's shape; OpenCode's off its API.
   */
  'attachment.chat',
  /**
   * Sends a conversation tail first to an attachment whose
   * `session.attach` says `chatTail`: its `reset` carries the last turns and
   * `before`, the offset they start at, and `attachment.chat.older` is
   * answered with the turns before an offset.
   */
  'attachment.chat.older',
  /**
   * Names each image of a Claude Code conversation by where it is (`ref`)
   * instead of sending its preview, to an attachment whose `session.attach`
   * says `chatImages`, and answers `attachment.chat.image` with
   * `attachment.chat.image.data`: the preview of one of them.
   */
  'attachment.chat.image',
  /**
   * Answers `attachment.history` with `attachment.history.page`: the pane's
   * scrollback and screen as tmux holds them, for a watcher to scroll through
   * in the console without moving the pane anyone else is looking at.
   */
  'attachment.history',
  /**
   * Answers a `session.attach` that names an `inputStream` with
   * `attachment.input.received`: how much of that stream reached the
   * terminal, so a browser that lost its connection sends the rest again.
   */
  'attachment.input.received',
  /**
   * Answers `device.attach`: the session has a simulator or emulator of its
   * own on this host, whose screen streams as JPEG frames and which takes
   * `device.input`.
   */
  'device.screen',
  /**
   * Answers `port.list` and `port.open`: the TCP ports a session's own
   * processes listen on, each reachable as an attachment of raw bytes, for the
   * console's Browser tab.
   */
  'port.forward',
  /**
   * Answers `desktop.open`: the host's own desktop, through the
   * screen-sharing server on its loopback, as an attachment of RFB bytes the
   * console draws with a VNC viewer (`desktop.ts`). Named by every runner that
   * can; whether the host shares its desktop is the host owner's call, and a
   * host that does not answers `DESKTOP_001`.
   */
  'desktop.stream',
  /**
   * Takes a `session.create` with `cloud`: the runner starts the task in
   * Claude Code's cloud (`claude --cloud`) from a checkout of the repository
   * and reports the cloud session's id, instead of opening a terminal.
   */
  'session.cloud',
  /**
   * Takes a `session.create` with `cloud` for Codex: the runner starts a thread
   * in Codex cloud with the host's ChatGPT sign-in, reports the thread's id,
   * and from then on follows its newest turn and reports where it stands as the
   * session's status. Named apart from `session.cloud.codex`, which a runner
   * that drove `codex cloud exec` (legacy environments only) named, so the
   * control plane never sends a Codex cloud start to one of those.
   */
  'session.cloud.codex.threads',
  /**
   * What a runner that drove `codex cloud exec` named for Codex cloud. Kept so
   * its hello still reads as it was meant; the control plane sends it no Codex
   * cloud start (`session.cloud.codex.threads`).
   */
  'session.cloud.codex',
  /**
   * Answers `cloud.reply` with `cloud.replied`: a reply typed in a Claude Code
   * cloud session's chat, sent with the host's own `claude -p … --cloud <id>`,
   * which wakes the session when it is idle (`cloud-reply.ts`).
   */
  'session.cloud.reply',
  /**
   * Takes a `session.create` whose launch names a cloud session to continue
   * (`launch.teleport`): the agent starts with `claude --teleport <id>` in the
   * new worktree, and a restart reopens that conversation with `--continue`.
   */
  'session.teleport',
  /**
   * Takes a `session.create` with `cloud` for Antigravity: the runner starts a
   * conversation in Google's Remote Agents with the host's own `agy`
   * (`agy --remote-agent --project <launch.remote.project>`), reports its id
   * and leaves it running there.
   */
  'session.cloud.antigravity',
  /**
   * Takes `session.watch` and `session.unwatch`: it scans a live session's
   * screen for a pattern on every pass it already makes, and reports a match
   * as a `terminal.matched` log entry carrying a count, never the text.
   */
  'session.watch',
  /**
   * Holds a WhatsApp linked device for the owner: answers `whatsapp.link`,
   * `whatsapp.unlink` and `whatsapp.send`, and sends `whatsapp.state`,
   * `whatsapp.messages` and `whatsapp.chats`.
   */
  'whatsapp',
  /**
   * Hands over a voice note its WhatsApp device received: it sends
   * `voiceSeconds` on each, and answers `whatsapp.media.get` with
   * `whatsapp.media`, so the owner's bots hear them.
   */
  'whatsapp.voice',
  /**
   * Answers `whatsapp.send.voice` with `whatsapp.sent`: a voice note a bot
   * spoke, sent as a playable push-to-talk message.
   */
  'whatsapp.voice.send',
  /**
   * Answers `whatsapp.react` with `whatsapp.sent`: a reaction a bot leaves on
   * a message in a chat it answers.
   */
  'whatsapp.react',
  /**
   * Hands over an image its WhatsApp device received: it answers
   * `whatsapp.media.get` with `kind: 'image'` with `whatsapp.media`, a JPEG
   * scaled down to fit one frame when WhatsApp's is larger, so the owner's
   * bots see it.
   */
  'whatsapp.image',
  /**
   * Holds a Telegram bot for the owner, long-polling the Bot API on its token:
   * answers `telegram.link`, `telegram.unlink` and `telegram.send`, and sends
   * `telegram.state` and `telegram.messages`.
   */
  'telegram',
  /**
   * Logs `file.shared` for each file an agent shares, and answers
   * `shared.preview.get` with `shared.preview`: the JPEG preview it kept of
   * a shared image, for a bot to show.
   */
  'shared.preview',
  /**
   * Answers `transcript.read` with `transcript.page`: a page of the session's
   * conversation, the chat view's entries, for a reader with no browser
   * attached (a bot, the CLI, an MCP client).
   */
  'transcript.read',
  /**
   * Answers `host.exec` with `host.exec.result`: one program run to completion
   * for a bot, when this host's own exec policy lets it.
   */
  'host.exec',
  /**
   * Answers `bot.turn` with `bot.turn.output` and `bot.turn.ended`, and takes
   * `bot.turn.stop`: a bot's turn run as headless Claude Code in its own
   * folder on this host, when this host's exec policy is `full`
   * (`bot-turn.ts`).
   */
  'bot.turn',
  /**
   * Keeps a bot's home for its `bot.turn`: takes the turn's `bot`, `manual`,
   * `userFile` and `seed`, prepares the folder and writes the manual into it.
   * A runner naming `bot.turn` without this ignores them, so the relay sends a
   * home turn only to a runner naming both.
   */
  'bot.home',
  /**
   * Takes `bot.home.write` (a document from Settings into the home, between
   * turns) and sends `bot.home.backup` after every commit of a home.
   */
  'bot.home.write',
  /**
   * Answers `bot.computer.look` and `bot.computer.read`: what the Computer
   * tab shows of a bot's home, its files and its jobs.
   */
  'bot.computer',
  /**
   * Hands a bot's turn its Oppenheimer tools (`bot.turn`'s `tools`): asks
   * for them with `bot.tool.list` and calls them with `bot.tool.call` on
   * the turn's `commandId`.
   */
  'bot.tools',
  /**
   * Runs `bot.turn`'s `guest` turns (a contact's, a group's) outside the
   * home, with no tools, MCP server or settings. A runner without it would
   * run one in the home with a shell, so the relay sends none to it.
   */
  'bot.guests',
  /**
   * Runs `bot.turn` on a Claude subscription's token (`credential.subscription`),
   * as `CLAUDE_CODE_OAUTH_TOKEN`. A runner without it would send the token as
   * an API key, which Anthropic refuses, so the relay sends none to it.
   */
  'bot.subscription',
  /**
   * Runs a bot's jobs on its host (`opp job`) and sends `bot.job.ended` when
   * one ends.
   */
  'bot.job',
  /**
   * Answers `terminal.drive` with `terminal.screen`: a bot types into a
   * blank-terminal session's window and reads its screen back, when this
   * host's exec policy is `full`.
   */
  'terminal.drive',
  /**
   * Answers `computer.act` with `computer.screen`: a bot looks at this host's
   * screen and uses its mouse and keyboard, when the person on the host turned
   * that on with `runner computer on`.
   */
  'computer.use',
  /**
   * Answers `browser.act` with `browser.page`: a bot drives a browser of its
   * own on this host, when the person on the host turned that on with `runner
   * browser on`.
   */
  'browser.use',
  /**
   * Takes `browser.act`'s `handoff` and `submit` and its `snapshot`: the page
   * answers with the snapshot its refs belong to and which controls submit
   * something consequential, a ref from another snapshot or one whose control
   * changed is refused, a plain click on a consequential control is refused,
   * and a submit clicks only once the page still shows what was approved.
   */
  'browser.verified',
  /**
   * Answers `session.windows.list`, `session.window.open` and
   * `session.window.close` with `session.windows`: the session's windows
   * after the command, so the console's Terminal tab learns the index of the
   * shell it opened. A runner without it opens and closes windows without a
   * word back.
   */
  'session.windows.list',
  /**
   * Answers `session.changes.read` with `session.changes`: the files a
   * session's checkouts changed since the branch left its base, or not
   * committed yet, with their counts and patches, read with git on the host
   * for the console's Review. A runner without it is never asked.
   */
  'session.changes.read',
  /**
   * Takes `agent` on `session.window.open`: the new window starts that coding
   * agent in the session's worktree, beside the session's own in window 0. A
   * runner without it would open a plain shell and ignore the field, so the
   * control plane refuses the open before sending it.
   */
  'session.window.agent',
  /**
   * Answers `host.settings.set` with `host.settings`: a bot turns this host's
   * browser, screen or exec policy on or off when the person asked it to.
   */
  'host.settings',
  /**
   * Takes the preference fields on `host.settings.set` and answers
   * `host.settings` with `preferences`: what idle stop, agent updates,
   * WhatsApp, Telegram, the device screen width and the release channel are
   * on this host, set from the console.
   * A runner without it is sent none of them.
   */
  'host.preferences',
  /**
   * Takes `remoteControl` on `host.settings.set`: the account's "Show sessions
   * in the Claude app" switch, sent at each hello and whenever it changes.
   * A runner without it is never sent the field.
   */
  'host.remote-control',
  /**
   * Answers `host.diagnose` with `host.diagnosis`: what the runner finds wrong
   * with its host, for the host's card in the console.
   */
  'host.diagnose',
] as const;
export type RunnerCapability = (typeof RUNNER_CAPABILITIES)[number];

/**
 * The capability a runner names to take a cloud session of each agent a host
 * starts in its vendor's cloud. A runner that named only `session.cloud`
 * predates Codex cloud and would refuse a Codex one.
 */
export const HOST_CLOUD_CAPABILITIES = {
  'claude-code': 'session.cloud',
  codex: 'session.cloud.codex.threads',
  antigravity: 'session.cloud.antigravity',
} as const satisfies Record<HostCloudAgentId, RunnerCapability>;

/**
 * The capabilities a hello named that this side knows, in order. The hello
 * carries plain strings so a runner newer than its control plane (a rollback,
 * a staggered deploy) still links: what the control plane has never heard of
 * is dropped here rather than failing the whole hello.
 */
export function knownCapabilities(named: readonly string[]): RunnerCapability[] {
  return named.filter((name): name is RunnerCapability =>
    (RUNNER_CAPABILITIES as readonly string[]).includes(name),
  );
}

/** The longest version of a runner, as a hello names its own and `host.update` asks for one. */
const RUNNER_VERSION_MAX_CHARS = 64;

/** The longest id a runner gives one run of its process. */
const RUN_ID_MAX_CHARS = 64;

/** The longest name of one capability. */
const CAPABILITY_NAME_MAX_CHARS = 64;

/**
 * The first message after the upgrade. The control plane reconciles the
 * snapshot against its own state rather than replaying a queue, and refuses a
 * runner below `min_supported` with an `update_required` hint rather than
 * dropping it.
 */
export const helloSchema = z.object({
  type: z.literal('hello'),
  runnerVersion: z.string().min(1).max(RUNNER_VERSION_MAX_CHARS),
  protocol: protocolRangeSchema,
  /** A random id the runner mints at process start; event idempotency keys are `<runId>:<n>`. */
  runId: z.string().min(1).max(RUN_ID_MAX_CHARS),
  host: hostFactsSchema,
  /** Every session this host holds, however the control plane thinks they stand. */
  sessions: z.array(sessionSnapshotSchema),
  /**
   * Commands this runner takes beyond what every runner of its protocol
   * version does. The control plane sends one of these only to a runner that
   * named it, so an older runner is refused up front instead of logging a
   * frame it does not know while the console waits for a paste that never
   * comes. Absent is none. Open-ended on purpose; read through
   * `knownCapabilities`.
   */
  capabilities: z
    .array(z.string().min(1).max(CAPABILITY_NAME_MAX_CHARS))
    .max(HELLO_CAPABILITIES_MAX)
    .default([]),
});

export type HelloMessage = z.infer<typeof helloSchema>;

/** The longest name of the channel a host's releases come from. */
export const RELEASE_CHANNEL_MAX_CHARS = 64;

/** Every 15 s. What changes about a host and its sessions while nothing is asked of it. */
export const heartbeatSchema = z.object({
  type: z.literal('heartbeat'),
  sentAt: wireInstant(),
  /** The update channel this host follows, so the control plane can offer the right release. */
  channel: z.string().min(1).max(RELEASE_CHANNEL_MAX_CHARS),
  /**
   * The host's facts, re-read — **the same `Facts` shape registration sends**, not
   * a thinner summary: a second, narrower host-facts variant is how two
   * descriptions of one machine drift. A tool just installed, or a disk that has
   * filled, shows without waiting for a re-registration.
   */
  host: hostFactsSchema,
  load: z.object({
    /** One-minute load average, as the kernel reports it. Not part of `Facts`. */
    loadAverage1m: z.number().min(0),
    /** What a new process could have without swapping. Omitted where the runner cannot read it honestly. */
    memoryAvailableBytes: z.number().int().min(0).optional(),
  }),
  sessions: z.array(sessionSnapshotSchema),
});

export type HeartbeatMessage = z.infer<typeof heartbeatSchema>;

/** The cap on one event's payload. It never carries pane text: PTY bytes never reach Postgres. */
export const PROTOCOL_MAX_EVENT_PAYLOAD_BYTES = 8 * 1024;

/** The longest key of one event, and the longest id of the batch it travels in. */
export const EVENT_IDEMPOTENCY_KEY_MAX_CHARS = 128;
export const EVENT_BATCH_ID_MAX_CHARS = 64;

/** The shortest key: one character of a run's id, the colon and one digit. */
const EVENT_IDEMPOTENCY_KEY_MIN_CHARS = 3;

/** The longest name of what an event records (`agent.notified`). */
const EVENT_KIND_MAX_CHARS = 64;

/** The most events of one session a batch carries. */
const EVENT_BATCH_MAX_EVENTS = 256;

/**
 * `<runId>:<n>` — the writer's own idempotency key. It depends on nothing the
 * control plane hands out, so it survives any reconnect, and it is what the
 * acknowledgement below names a row by.
 */
export const eventIdempotencyKeySchema = z
  .string()
  .min(EVENT_IDEMPOTENCY_KEY_MIN_CHARS)
  .max(EVENT_IDEMPOTENCY_KEY_MAX_CHARS)
  .regex(/^[A-Za-z0-9_-]+:\d+$/);

/**
 * One entry for a session's append-only log, which is the truth per session.
 *
 * `seq` is absent on purpose: it is assigned by the **control plane** under a
 * row lock, so a buggy or hostile host cannot create gaps or regress the log.
 */
export const sessionEventSchema = z.object({
  idempotencyKey: eventIdempotencyKeySchema,
  kind: z.string().min(1).max(EVENT_KIND_MAX_CHARS),
  /**
   * The event's payload, as a **JSON string** rather than an object.
   *
   * That is what makes the 8 KB cap real in both languages: `maxLength` on a
   * string survives the trip to JSON Schema, so the generated Go refuses an
   * oversized payload exactly where the control plane does. As a nested object
   * the cap could only be a Zod `refine`, which does not survive emission. The
   * control plane parses this and stores jsonb; the wire carries text.
   */
  payload: z.string().max(PROTOCOL_MAX_EVENT_PAYLOAD_BYTES),
  occurredAt: wireInstant(),
});

export type SessionEvent = z.infer<typeof sessionEventSchema>;

/**
 * A batch for one session's log. The append and the fold happen in one
 * transaction, so the sidebar is never eventually-consistent with its own log.
 *
 * `batchId` exists because a WebSocket cannot tell "persisted before the
 * disconnect" from "never arrived". The handshake is therefore explicit: the
 * runner keeps a batch until an `events.ack` naming this `batchId` accounts for
 * every key in it, and resends the batch otherwise. A resend is harmless
 * because the append is idempotent per key — `(sessionId, idempotencyKey)` is
 * unique, and keys already in the log are skipped — so a batch replayed after a
 * dropped ack, or cut off by a crash before it committed, appends only what was
 * not yet seen and the fold runs over exactly that.
 */
export const eventsAppendSchema = z.object({
  type: z.literal('events.append'),
  batchId: z.string().min(1).max(EVENT_BATCH_ID_MAX_CHARS),
  sessionId: sessionIdSchema,
  events: z.array(sessionEventSchema).min(1).max(EVENT_BATCH_MAX_EVENTS),
});

export type EventsAppendMessage = z.infer<typeof eventsAppendSchema>;

/**
 * The control plane's answer to one `events.append`, and the only thing that
 * lets a runner drop a batch from memory.
 *
 * `accepted` lists the keys now durable — the rows that landed *and* the rows a
 * previous attempt had already landed, since `DO NOTHING` makes those
 * indistinguishable and both mean "stop resending this". A key in neither list
 * was not accounted for, so the runner resends the batch.
 */
export const eventsAckSchema = z.object({
  type: z.literal('events.ack'),
  batchId: z.string().min(1).max(EVENT_BATCH_ID_MAX_CHARS),
  accepted: z.array(eventIdempotencyKeySchema),
  /**
   * Keys the control plane refuses and the runner must not resend — an
   * oversized payload, an unknown kind, a session it no longer owns. Absent
   * means nothing was refused.
   */
  rejected: z
    .array(
      z.object({
        idempotencyKey: eventIdempotencyKeySchema,
        reason: z.string().min(1).max(REASON_MAX_CHARS),
      }),
    )
    .optional(),
});

export type EventsAckMessage = z.infer<typeof eventsAckSchema>;

// control plane → runner

/**
 * Launch a session: the directories to make, the repositories to check out, and
 * where the agent starts.
 *
 * Every path segment is an id or a unique-constrained column, so the runner
 * derives `<account>/<workspace>/sessions/<sessionSlug>/` without asking: the
 * account is the one it was paired with (`POST /hosts/register` answers it),
 * and the workspace travels here. No project travels: a project is metadata,
 * and nothing on a host is named after it. `branch` is always the session's own
 * — `oppenheimer/<session>`, or the name its checkouts already recorded —
 * created from each checkout's base and never the base itself.
 */
export const sessionCreateSchema = z
  .object({
    type: z.literal('session.create'),
    commandId: commandIdSchema,
    sessionId: sessionIdSchema,
    organizationSlug: gitRefSchema,
    /**
     * The workspace the session is in. The runner names the work folder's level
     * under its account by it, `<account>/<workspace>/sessions/<sessionSlug>/`:
     * an id, because a path never changes after it is made and a slug can be
     * edited. The account is not here: it is the pairing's.
     */
    workspaceId: wireUuid(),
    sessionSlug: gitRefSchema,
    agent: protocolAgentSchema,
    /**
     * How the agent is started: the model, the permission level and the effort
     * somebody chose in the composer's foot row; structured rather than argv
     * (`launchOptionsSchema` says why).
     *
     * The fold keeps them on the session so a restart reproduces the launch.
     */
    launch: launchOptionsSchema,
    /**
     * The person's first task, if the composer supplied one.
     *
     * The runner appends it to the agent's **argv** as the catalog's
     * `launch.prompt` says, rather than sending a `session.input` after
     * `session.started`: input needs the agent up, a moment only the host can
     * name.
     *
     * Set, the control plane has already written `prompt.first` to the log and
     * the runner writes nothing; unset, the runner reports the first message off
     * the transcript instead. The field is what decides which, so the two
     * writers never collide and never need a shared key.
     */
    prompt: promptTextSchema.optional(),
    /**
     * The files attached to the first task in the composer (the field keeps
     * its first name; images, PDF and text since `session.files`). Like
     * `session.image`, the bytes are **not** here: the control plane parks each
     * under its `imageId` and the runner pulls it once over HTTPS
     * (`GET /hosts/self/images/{imageId}`) before it starts the agent, saves it
     * outside the worktree, and appends its path to `prompt` so the agent reads
     * it with the task.
     *
     * Present only with a `prompt`, each named once (the refine below), and
     * sent only to a runner whose `hello` named `session.create.images`: an
     * older runner would drop the field and launch the task without the files.
     * A type beyond the images goes only to a runner that also named
     * `session.files`.
     */
    images: z
      .array(
        z.object({
          imageId: commandIdSchema,
          mediaType: z.enum(SESSION_FILE_MEDIA_TYPES),
        }),
      )
      .max(SESSION_CREATE_MAX_FILES)
      .optional(),
    /** The session's own branch. Present exactly when there are checkouts. */
    branch: gitRefSchema.optional(),
    /**
     * A folder session: the agent starts in this folder, which must already
     * exist on the host. Nothing is cloned, nothing written, and closing the
     * session only ends its terminal. Never with checkouts, and sent only to a
     * runner whose `hello` named `session.folder`.
     */
    folder: hostPathSchema.optional(),
    checkouts: z.array(
      z.object({
        checkoutId: checkoutIdSchema,
        githubRepoId: githubRepoIdSchema,
        repositoryFullName: gitRefSchema,
        /** Never reused inside a session: a retired name would inherit a stranger's history. */
        directoryName: gitRefSchema,
        baseBranch: gitRefSchema,
        /**
         * Cut the session's new branch from this commit instead of
         * `baseBranch`'s tip: a child's own worktree starting where its
         * parent's HEAD is, on the parent's host, whose store holds it. Sent
         * only for a child a `session.spawn` asked for, so only to a runner
         * that sends one; an older runner would cut from `baseBranch`.
         */
        startCommit: commitIdSchema.optional(),
      }),
    ),
    /**
     * Where the agent is launched. Set, it starts inside that checkout with the
     * others as `../siblings`; null, it starts in the session directory with
     * every checkout a peer.
     */
    cwdCheckoutId: checkoutIdSchema.nullable(),
    /**
     * A cloud session: the runner does not open a terminal. For Claude Code it
     * fetches the one checkout's repository with this token (minted for that
     * repository alone and sealed to the host, as `repository.prepare`'s is: a
     * credential ask names a live checkout, and a cloud session leaves none on
     * the host), checks out its base in a scratch directory, runs
     * `claude --cloud` there with `prompt` and removes the scratch directory.
     * For Codex it starts a thread in Codex cloud on the checkout's base
     * branch and needs no checkout, so the token goes unused. Either way it reports the
     * cloud session's id on `session.started` (`agentSessionId`).
     *
     * Only with an agent of `HOST_CLOUD_AGENT_IDS`, one checkout and a prompt,
     * and sent only to a runner whose `hello` named `session.cloud` (Claude
     * Code) or `session.cloud.codex` (Codex).
     */
    cloud: z
      .object({
        /** The installation token, sealed to the host's Ed25519 identity. Base64. */
        sealed: z.base64(),
        expiresAt: wireInstant(),
      })
      .optional(),
    /**
     * A Codex cloud session's environment: an environment id the person
     * copied from ChatGPT's Codex Cloud settings. Absent, the runner starts the
     * task in Codex's default environment with the repository. Only on a Codex
     * cloud session.
     */
    codexEnvironment: codexEnvironmentRefSchema.optional(),
    /**
     * Who the session's commits are by: its creator, in the account the host
     * was paired with. The runner sets git's author and committer from it on
     * the session's environment, so work done on a machine several accounts
     * paired is signed as the account it was done for. Absent, the machine's
     * own git configuration signs it, as before. An older runner ignores it.
     */
    gitAuthor: gitAuthorSchema.optional(),
    /**
     * Present when another session's agent asked for this one (`session.spawn`):
     * the runner keeps it as that session's child, tells the parent when it
     * needs attention or ends (unless `quiet`), and ends it with the parent
     * (unless `outliveParent`). `keep` brings it back after a reboot, as
     * `runner sessions run --keep` does. Only ever sent in answer to a spawn,
     * so a runner that sends none is never sent it.
     */
    child: z
      .object({
        parentSessionId: sessionIdSchema,
        outliveParent: z.boolean(),
        quiet: z.boolean(),
        keep: z.boolean(),
      })
      .optional(),
  })
  /** A session is in a folder or in its checkouts, never both and never neither. */
  .refine((message) => (message.folder === undefined) === message.checkouts.length > 0, {
    path: ['folder'],
  })
  .refine((message) => (message.branch !== undefined) === message.checkouts.length > 0, {
    path: ['branch'],
  })
  /** A cloud session starts Claude Code or Codex from one repository with a task. */
  .refine(
    (message) =>
      message.cloud === undefined ||
      (isHostCloudAgent(message.agent) &&
        message.checkouts.length === 1 &&
        message.prompt !== undefined),
    { path: ['cloud'] },
  )
  .refine(
    (message) =>
      message.codexEnvironment === undefined ||
      (message.cloud !== undefined && message.agent === 'codex'),
    { path: ['codexEnvironment'] },
  )
  .refine(
    (message) =>
      attachedFilesAreValid(
        message.prompt,
        message.images?.map((image) => image.imageId),
      ),
    { path: ['images'] },
  );

export type SessionCreateMessage = z.infer<typeof sessionCreateSchema>;

/** Open a PTY on one window for one browser connection. The control plane allocates the id. */
export const sessionAttachSchema = z.object({
  type: z.literal('session.attach'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  window: windowIndexSchema,
  attachmentId: attachmentIdSchema,
  /** The browser's viewport at attach, so the pane is not resized a frame later. */
  cols: z.number().int().min(1).max(TERMINAL_CELLS_MAX),
  rows: z.number().int().min(1).max(TERMINAL_CELLS_MAX),
  /**
   * A watcher, not a typist: the host attaches tmux with `read-only,ignore-size`,
   * so the client can neither type into the pane nor resize it for the people
   * who can. The relay drops a read-only attachment's input as well; this is
   * the host's half of the same rule. Absent is a writer, as before.
   */
  readOnly: z.boolean().optional(),
  /**
   * The browser can ask for older turns and the relay will pass its asks
   * on, so the chat may be sent tail first (`attachment.chat.older`). Set
   * only for a runner that named that capability; absent, the whole history,
   * as before, so a runner newer than its control plane or console never
   * cuts a conversation nobody can scroll back through.
   */
  chatTail: z.boolean().optional(),
  /**
   * The browser asks for a chat's images one at a time and the relay will
   * pass its asks on, so the chat may name them instead of carrying their
   * previews (`attachment.chat.image`). Set only for a runner that named that
   * capability; absent, the previews come in the entries, as before.
   */
  chatImages: z.boolean().optional(),
  /**
   * The browser's own name for everything one terminal of its types, kept
   * across its reconnects. The runner counts what it typed into the pane under
   * it and answers with `attachment.input.received`; a later attach of the
   * same stream ends the earlier one, whose late keystrokes would otherwise
   * be typed twice. Set only for a runner that named that capability.
   */
  inputStream: wireStreamId().optional(),
});

export type SessionAttachMessage = z.infer<typeof sessionAttachSchema>;

/**
 * Input the **control plane** originates for a window nobody is watching: the
 * composer's line on a session with no pane open, a scripted command. It is
 * not the interactive path — a browser's keystrokes are bare binary frames on
 * the attach socket and are relayed as binary frames on the link, under the
 * attachment id the relay allocated — which is why this is keyed by window and
 * carries no attachment.
 */
export const sessionInputSchema = z.object({
  type: z.literal('session.input'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  window: windowIndexSchema,
  data: z.base64(),
});

export type SessionInputMessage = z.infer<typeof sessionInputSchema>;

/**
 * A file for a window's prompt (an image, a PDF, text; the type keeps its
 * first name). The bytes are **not** here: control frames
 * stay small, and one paste must not queue ahead of every pane on the host.
 * The control plane parks the upload under this command id, and the runner
 * pulls it once over HTTPS with its own assertion
 * (`GET /hosts/self/images/{commandId}`), writes it outside the worktree, and
 * pastes its path into the window as a bracketed paste.
 *
 * Sent only to a runner whose `hello` said it can take one (`session.image`),
 * and a type beyond the images only to one that named `session.files`.
 */
export const sessionImageSchema = z.object({
  type: z.literal('session.image'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  window: windowIndexSchema,
  mediaType: z.enum(SESSION_FILE_MEDIA_TYPES),
});

export type SessionImageMessage = z.infer<typeof sessionImageSchema>;

/**
 * Replenish one attachment's flow-control window.
 *
 * The browser acks the bytes it has consumed, the control plane relays that
 * credit here, and the runner resumes the attachment's PTY reads. Without it a
 * pane that outruns its 256 KB window stalls for good; with it a runaway build
 * stalls its own pane, never the link.
 *
 * The same shape on both hops (browser → control plane → runner). The credit is
 * a delta, never a running total: a lost frame then costs one window's worth of
 * throughput rather than desynchronising the counter.
 */
export const attachmentCreditSchema = z.object({
  type: z.literal('attachment.credit'),
  attachmentId: attachmentIdSchema,
  /** Bytes the consumer has drained since its last credit. */
  bytes: z.number().int().positive(),
});

export type AttachmentCreditMessage = z.infer<typeof attachmentCreditSchema>;

/** Resize one attachment's PTY. Resize is per attachment, not per window. */
export const sessionResizeSchema = z.object({
  type: z.literal('session.resize'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  attachmentId: attachmentIdSchema,
  cols: z.number().int().min(1).max(TERMINAL_CELLS_MAX),
  rows: z.number().int().min(1).max(TERMINAL_CELLS_MAX),
});

export type SessionResizeMessage = z.infer<typeof sessionResizeSchema>;

/**
 * Open a new tmux window in the session: a plain shell in its worktree, the
 * console's Terminal tab. A runner that named `session.windows.list` answers
 * with `session.windows`, `opened` the new window's index.
 */
export const sessionWindowOpenSchema = z.object({
  type: z.literal('session.window.open'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  name: z.string().min(1).max(FIELD_BOUNDS.displayName.max).optional(),
  /**
   * A second coding agent to start in the new window, in the same worktree.
   * Absent is a plain shell. Sent only to a runner whose hello named
   * `session.window.agent`. Window 0 stays the session's agent, the one its
   * state is read from.
   */
  agent: windowAgentSchema.optional(),
  /**
   * How that agent is started, as `session.create`'s launch carries it, and
   * meaningful only with `agent`. Each one given wins; each one absent falls
   * back to the session's own: its permission level always, its model and
   * effort only when `agent` is the session's agent (a model names one CLI's).
   * A runner from before these fields ignores them and takes that fallback.
   * The bounds are `launchOptionsSchema`'s, spelled again rather than shared:
   * a schema used twice is lifted into the JSON Schema's `$defs`, which would
   * rename `session.create`'s launch fields for every generator.
   */
  model: z.string().min(1).max(MODEL_ID_MAX).optional(),
  permission: z.enum(SESSION_PERMISSIONS).optional(),
  /** As `launchOptionsSchema.effort`: a level the model does not offer is dropped. */
  effort: z.enum(SESSION_EFFORTS).optional(),
  /**
   * The agent's first task, bounded as `session.create`'s, meaningful only
   * with `agent`: the runner hands it to the CLI as its trailing positional,
   * as it does window 0's, and never logs it. A runner from before this field
   * ignores it and starts the agent with no task.
   */
  prompt: promptTextSchema.optional(),
});

export type SessionWindowOpenMessage = z.infer<typeof sessionWindowOpenSchema>;

/**
 * Close one tmux window. The session survives its windows; window 0 is the
 * agent and is refused. A runner that named `session.windows.list` answers
 * with `session.windows`.
 */
export const sessionWindowCloseSchema = z.object({
  type: z.literal('session.window.close'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  window: windowIndexSchema,
});

export type SessionWindowCloseMessage = z.infer<typeof sessionWindowCloseSchema>;

/**
 * The session's windows, as tmux holds them now. Sent only to a runner whose
 * hello named `session.windows.list`; answered by `session.windows` with the
 * same `commandId`, or by `command.failed`.
 */
export const sessionWindowsListSchema = z.object({
  type: z.literal('session.windows.list'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
});

export type SessionWindowsListMessage = z.infer<typeof sessionWindowsListSchema>;

/** How many windows one `session.windows` names at most. */
export const SESSION_WINDOWS_MAX_ENTRIES = 64;

/**
 * A session's windows after a command, in index order: the answer a runner
 * that named `session.windows.list` gives `session.windows.list`,
 * `session.window.open` and `session.window.close` alike, under the command's
 * `commandId`. A refusal is `command.failed`, as before. `opened` is the
 * window an open made, which is also in `windows`.
 */
export const sessionWindowsSchema = z.object({
  type: z.literal('session.windows'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  windows: z.array(sessionWindowSchema).max(SESSION_WINDOWS_MAX_ENTRIES),
  opened: windowIndexSchema.optional(),
});

export type SessionWindowsMessage = z.infer<typeof sessionWindowsSchema>;

/**
 * Close the session: push each checkout's branch, then remove the worktrees and
 * prune.
 *
 * It **refuses when a checkout has unpushed work** unless the caller explicitly
 * accepts the loss, never passes `git worktree remove --force`, and relays
 * git's own refusal verbatim rather than paraphrasing it. Stopping a session is
 * a different verb and leaves every checkout on disk.
 */
export const sessionCloseSchema = z.object({
  type: z.literal('session.close'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  acceptUnpushedWork: z.boolean().default(false),
});

export type SessionCloseMessage = z.infer<typeof sessionCloseSchema>;

/** How long a terminal watch's pattern may be. */
export const TERMINAL_WATCH_PATTERN_MAX = 200;

/**
 * Watch a live session's screen for a pattern (an RE2 regular expression,
 * matched line by line), replacing any watch with this `watchId` and another
 * pattern. The runner
 * scans the screen it already reads on each pass, and appends
 * `terminal.matched` (`{ watchId, count }`) to the session's log when lines it
 * had not matched before match: the first at once, then at most one entry per
 * 5 seconds, and at most 100 entries before it drops the watch. The matched
 * text never leaves the host. Kept in memory: the control plane sends its
 * watches again on every hello. An invalid pattern is `command.failed`
 * `INVALID_PATTERN`.
 */
export const sessionWatchSchema = z.object({
  type: z.literal('session.watch'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  watchId: wireUuid(),
  pattern: z.string().min(1).max(TERMINAL_WATCH_PATTERN_MAX),
  /**
   * The count already reported for this watch, when the control plane sends
   * it again after the runner restarted: the runner counts on from it, so
   * its next report is past what the bot was told. A watch the runner still
   * holds with the same pattern is kept as it is.
   */
  count: z.number().int().min(0).optional(),
});

export type SessionWatchMessage = z.infer<typeof sessionWatchSchema>;

/** Stop a watch `session.watch` started; one the runner does not hold is no error. */
export const sessionUnwatchSchema = z.object({
  type: z.literal('session.unwatch'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  watchId: wireUuid(),
});

export type SessionUnwatchMessage = z.infer<typeof sessionUnwatchSchema>;

/**
 * End the agent and the tmux session and leave every checkout on disk, which
 * is what makes Restart possible afterwards: stop is not close.
 */
export const sessionStopSchema = z.object({
  type: z.literal('session.stop'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
});

export type SessionStopMessage = z.infer<typeof sessionStopSchema>;

/**
 * Recreate window 0 in the same worktrees. This is what a host reboot needs: it
 * shows every session as stopped with a Restart button, and nothing about the
 * checkouts has changed.
 */
export const sessionRestartSchema = z.object({
  type: z.literal('session.restart'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
});

export type SessionRestartMessage = z.infer<typeof sessionRestartSchema>;

/** Re-read the host's facts now, rather than waiting for the next heartbeat. */
export const hostPreflightSchema = z.object({
  type: z.literal('host.preflight'),
  commandId: commandIdSchema,
});

export type HostPreflightMessage = z.infer<typeof hostPreflightSchema>;

/**
 * Ask the runner what is wrong with its host: the checks `runner doctor` makes.
 * Changes nothing. Sent only
 * to a runner whose `hello` named `host.diagnose`; answered by `host.diagnosis`
 * with the same `commandId`.
 */
export const hostDiagnoseSchema = z.object({
  type: z.literal('host.diagnose'),
  commandId: commandIdSchema,
});

export type HostDiagnoseMessage = z.infer<typeof hostDiagnoseSchema>;

/** How much a finding matters: `fail` keeps the host from being used or loses something. */
export const HOST_FINDING_STATUSES = ['ok', 'warn', 'fail'] as const;
export type HostFindingStatus = (typeof HOST_FINDING_STATUSES)[number];

/** How many findings one `host.diagnosis` carries at most. */
export const HOST_DIAGNOSIS_MAX_FINDINGS = 100;

/** The longest sentence of a finding, in UTF-16 units; the runner cuts to it. */
export const HOST_FINDING_MAX_TEXT = 2_000;

/** The longest name of what a check looked at. */
const HOST_FINDING_CHECK_MAX_CHARS = 64;

/** What each check found, the ones with nothing to say against the host included. */
export const hostDiagnosisSchema = z.object({
  type: z.literal('host.diagnosis'),
  commandId: commandIdSchema,
  findings: z
    .array(
      z.object({
        /** What was looked at, in a word or two. */
        check: z.string().min(1).max(HOST_FINDING_CHECK_MAX_CHARS),
        status: z.enum(HOST_FINDING_STATUSES),
        /**
         * Names the problem for good (`DOCTOR_033`), whatever its words; absent
         * when `ok`. Open: a newer runner finds what this release does not know.
         */
        code: catalogCodeSchema.optional(),
        /** One sentence: the state when `ok`, the problem otherwise. */
        says: z.string().max(HOST_FINDING_MAX_TEXT),
        /** What to do about it. */
        fix: z.string().max(HOST_FINDING_MAX_TEXT).optional(),
        since: wireInstant().optional(),
      }),
    )
    .max(HOST_DIAGNOSIS_MAX_FINDINGS),
});

export type HostDiagnosisMessage = z.infer<typeof hostDiagnosisSchema>;

/**
 * Get a repository ready for a session that has not been asked for yet: clone
 * it (or fetch its base) and build the spare worktree a create then claims, so
 * the create that follows waits on neither. The console sends it the moment a
 * person picks a host and a repository in New session.
 *
 * Fire and forget: nothing is recorded and no session exists. The token the
 * clone needs travels **with** the command, minted for this repository alone
 * and sealed to the host's key as `credentials.grant` seals one, because a
 * credential ask names a session and there is none. It is used for this
 * command's git and dropped when it ends.
 */
export const repositoryPrepareSchema = z.object({
  type: z.literal('repository.prepare'),
  commandId: commandIdSchema,
  /**
   * Whose stores to warm: the work folder's `<account>/<workspace>/repos/`,
   * the account being the one the runner was paired with.
   */
  workspaceId: wireUuid(),
  githubRepoId: githubRepoIdSchema,
  repositoryFullName: gitRefSchema,
  baseBranch: gitRefSchema,
  /** The installation token, sealed to the host's Ed25519 identity. Base64. */
  sealed: z.base64(),
  expiresAt: wireInstant(),
});

export type RepositoryPrepareMessage = z.infer<typeof repositoryPrepareSchema>;

/**
 * List one directory on the host, for the folder picker. Absent `path`
 * is the home directory of the user the runner runs as. Sent only to a runner
 * whose `hello` named `fs.list`; answered by `fs.listing` with the same
 * `commandId`, or by `command.failed` (`FS_001` not found, `FS_002` not a
 * directory, `FS_003` not readable).
 */
export const fsListSchema = z.object({
  type: z.literal('fs.list'),
  commandId: commandIdSchema,
  path: hostPathSchema.optional(),
});

export type FsListMessage = z.infer<typeof fsListSchema>;

/** How many directories one `fs.listing` names at most. */
export const FS_LISTING_MAX_ENTRIES = 500;

/** The longest name of a directory, as macOS and Linux file systems take one. */
const DIRECTORY_NAME_MAX_CHARS = 255;

/** The shortest name `fs.find` searches for: one letter matches nearly everything. */
export const FS_FIND_MIN_QUERY = 2;

/** How many levels under its `path` `fs.find` walks. */
export const FS_FIND_MAX_DEPTH = 4;

/**
 * A directory's sub-directories: names only, never files and never contents.
 * Hidden ones are left out. A sub-directory that is a git repository carries
 * the branch its checkout is on.
 */
export const fsListingSchema = z.object({
  type: z.literal('fs.listing'),
  commandId: commandIdSchema,
  /** The directory listed, absolute and cleaned. */
  path: hostPathSchema,
  /** Its parent, or null at the root. */
  parent: hostPathSchema.nullable(),
  /** The home directory, so the picker can show `~`. */
  home: hostPathSchema,
  /** The listed directory's own branch, when it is a repository. */
  branch: z.string().min(1).max(FIELD_BOUNDS.gitRef.max).optional(),
  entries: z
    .array(
      z.object({
        name: z.string().min(1).max(DIRECTORY_NAME_MAX_CHARS),
        branch: z.string().min(1).max(FIELD_BOUNDS.gitRef.max).optional(),
      }),
    )
    .max(FS_LISTING_MAX_ENTRIES),
  /** More directories were there than `entries` carries. */
  truncated: z.boolean().optional(),
});

export type FsListingMessage = z.infer<typeof fsListingSchema>;

/** The most arguments one `host.exec` carries, the program included. */
export const HOST_EXEC_MAX_ARGS = 64;

/** The longest one argument may be, in characters. */
export const HOST_EXEC_MAX_ARG_LENGTH = 8_192;

/** How long a run may last when `host.exec` names no timeout, in seconds. */
export const HOST_EXEC_DEFAULT_TIMEOUT_SECONDS = 60;

/** The longest a run may last, in seconds. */
export const HOST_EXEC_MAX_TIMEOUT_SECONDS = 600;

/** How many bytes of each stream `host.exec.result` keeps: the last ones. */
export const HOST_EXEC_OUTPUT_MAX_BYTES = 32_768;

/**
 * Run one program on the host for a bot, to completion.
 *
 * `argv` is the program and its arguments, run directly, never through a
 * shell: a pipe or a `;` is an argument like any other, so the host's policy
 * decides on the program that actually runs. The policy is the host's own
 * (`runner exec`), read on every call: `off` (the default) refuses everything,
 * `allowlist` runs only the programs it names, `full` runs anything. The
 * control plane never sees or changes it.
 *
 * The run starts in `cwd` when given, otherwise in the bot's own folder under
 * the host's workspaces (`bots/<home>`), which the runner creates and keeps.
 * Stdin is empty. Sent only to a runner whose `hello` named `host.exec`;
 * answered by `host.exec.result` with the same `commandId`, or by
 * `command.failed` (`EXEC_001` exec is off on this host, `EXEC_002` the program
 * is not allowed, `EXEC_003` the folder is not usable, `EXEC_004` the program
 * could not be started).
 */
export const hostExecSchema = z.object({
  type: z.literal('host.exec'),
  commandId: commandIdSchema,
  argv: z.array(z.string().min(1).max(HOST_EXEC_MAX_ARG_LENGTH)).min(1).max(HOST_EXEC_MAX_ARGS),
  cwd: hostPathSchema.optional(),
  /** The bot's own folder's name: lowercase letters, digits and dashes. */
  home: botHomeSlug(),
  timeoutSeconds: z.number().int().min(1).max(HOST_EXEC_MAX_TIMEOUT_SECONDS),
});

export type HostExecMessage = z.infer<typeof hostExecSchema>;

/**
 * How a `host.exec` run ended. `exitCode` is null when the program did not
 * exit on its own: it ran past its timeout (`timedOut`) and its whole process
 * group was killed, or a signal ended it. Each stream keeps its last
 * `HOST_EXEC_OUTPUT_MAX_BYTES` bytes, with `*Truncated` saying more was there.
 */
export const hostExecResultSchema = z.object({
  type: z.literal('host.exec.result'),
  commandId: commandIdSchema,
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  stdout: z.string(),
  stderr: z.string(),
  stdoutTruncated: z.boolean().optional(),
  stderrTruncated: z.boolean().optional(),
  /** Where it ran, absolute and cleaned. */
  cwd: hostPathSchema,
  durationMs: z.number().int().min(0),
});

export type HostExecResultMessage = z.infer<typeof hostExecResultSchema>;

/** What a host lets bots run, as `runner exec mode` names it. */
export const HOST_EXEC_MODES = ['off', 'allowlist', 'full'] as const;
export type HostExecMode = (typeof HOST_EXEC_MODES)[number];

/** A host switch as `runner browser` and `runner computer` take it. */
export const HOST_SWITCH_STATES = ['on', 'off'] as const;
export type HostSwitchState = (typeof HOST_SWITCH_STATES)[number];

/** The most programs one `host.settings.set` adds to the exec allowlist. */
export const HOST_EXEC_ALLOW_MAX = 32;

/** The longest entry a `host.settings.set` adds to it. */
const HOST_EXEC_ALLOW_ENTRY_MAX_CHARS = 1_024;

/** One exec allowlist entry: a program name, or an absolute path or glob. */
const hostExecAllowEntrySchema = z
  .string()
  .min(1)
  .max(HOST_EXEC_ALLOW_ENTRY_MAX_CHARS)
  .regex(/^\S+$/);

/**
 * Change what this host lets bots do, when the person asked a bot to:
 * the same
 * files `runner browser`, `runner computer` and `runner exec` write. Each
 * field is optional and only a field that is given changes: `browser` and
 * `computer` turn those `on` or `off`, `execMode` sets the exec mode, and
 * `execAllow` adds programs to the exec allowlist (never removes one). Sent
 * only to a runner whose `hello` named `host.settings`; answered by
 * `host.settings` with the same `commandId` and what the host now allows, or
 * by `command.failed` (`EXEC_005`, `COMPUTER_005`, `BROWSER_005` the file
 * cannot be written, `EXEC_008` an allowlist entry is not a program name or
 * an absolute path, `EXEC_009` the allowlist would outgrow its file). Every
 * check runs before any file is written; a write that fails after another
 * landed says in its detail what was already saved.
 */
export const hostSettingsSetSchema = z.object({
  type: z.literal('host.settings.set'),
  commandId: commandIdSchema,
  browser: z.enum(HOST_SWITCH_STATES).optional(),
  computer: z.enum(HOST_SWITCH_STATES).optional(),
  execMode: z.enum(HOST_EXEC_MODES).optional(),
  execAllow: z.array(hostExecAllowEntrySchema).min(1).max(HOST_EXEC_ALLOW_MAX).optional(),
  /**
   * The host's preferences, from the console; sent only to a runner whose
   * `hello` named `host.preferences`. Each one given replaces the host's
   * saved choice (`default` clears it); one the host's own environment sets
   * is left as it is and named in the answer's `pinned`. The release channel
   * takes effect on the next update check, the rest when the runner restarts,
   * which it does on its own after answering when one of them changed.
   */
  idleStop: z.string().max(HOST_IDLE_STOP_MAX_CHARS).regex(HOST_IDLE_STOP_PATTERN).optional(),
  agentUpdates: z.enum(HOST_PREFERENCE_SWITCHES).optional(),
  whatsapp: z.enum(HOST_PREFERENCE_SWITCHES).optional(),
  telegram: z.enum(HOST_PREFERENCE_SWITCHES).optional(),
  deviceScreenWidth: z
    .string()
    .max(HOST_DEVICE_SCREEN_WIDTH_MAX_CHARS)
    .regex(HOST_DEVICE_SCREEN_WIDTH_PATTERN)
    .optional(),
  releaseChannel: z.enum(HOST_RELEASE_CHANNELS).optional(),
  /**
   * The account's "Show sessions in the Claude app": `on` starts this host's
   * Claude Code sessions with Remote Control from their next start or
   * restart. Sent only to a runner whose `hello` named `host.remote-control`;
   * `on` is refused with `REMOTE_001` when this host's `claude` has no
   * `--remote-control`, and nothing is written.
   */
  remoteControl: z.enum(HOST_SWITCH_STATES).optional(),
});

export type HostSettingsSetMessage = z.infer<typeof hostSettingsSetSchema>;

/** The size of the file a host keeps its exec allowlist in, which bounds the list and each entry. */
const HOST_EXEC_ALLOW_FILE_MAX_BYTES = 64 * 1024;

/**
 * The longest idle stop or device screen width a host reports: more than the
 * console may set, because the host's own environment can hold another form.
 */
const HOST_PREFERENCE_VALUE_MAX_CHARS = 16;

/** What a host lets bots do after a `host.settings.set`. */
export const hostSettingsSchema = z.object({
  type: z.literal('host.settings'),
  commandId: commandIdSchema,
  browser: z.enum(HOST_SWITCH_STATES),
  computer: z.enum(HOST_SWITCH_STATES),
  execMode: z.enum(HOST_EXEC_MODES),
  /**
   * The whole allowlist, as long as the host's file holds (64 KB): `runner
   * exec allow` bounds neither the count nor an entry, so neither is bounded
   * here below what that file can carry, or a saved change would read as lost.
   */
  execAllow: z
    .array(z.string().max(HOST_EXEC_ALLOW_FILE_MAX_BYTES))
    .max(HOST_EXEC_ALLOW_FILE_MAX_BYTES),
  /**
   * What the host's preferences are now, each as it is in effect (the
   * environment's, else the saved choice, else `default`), from a runner
   * that named `host.preferences`.
   */
  preferences: z
    .object({
      idleStop: z.string().max(HOST_PREFERENCE_VALUE_MAX_CHARS),
      agentUpdates: z.enum(HOST_PREFERENCE_SWITCHES),
      whatsapp: z.enum(HOST_PREFERENCE_SWITCHES),
      telegram: z.enum(HOST_PREFERENCE_SWITCHES),
      deviceScreenWidth: z.string().max(HOST_PREFERENCE_VALUE_MAX_CHARS),
      releaseChannel: z.enum(HOST_RELEASE_CHANNELS),
      /** The ones set by the runner's environment on the host, which the console cannot change. */
      pinned: z.array(z.enum(HOST_PREFERENCE_NAMES)).max(HOST_PREFERENCE_NAMES.length),
      /** Whether the runner restarts now to apply a change this message answers. */
      restarting: z.boolean(),
    })
    .optional(),
  /** Whether this host starts Claude Code with Remote Control; from a runner that named `host.remote-control`. */
  remoteControl: z.enum(HOST_SWITCH_STATES).optional(),
});

export type HostSettingsMessage = z.infer<typeof hostSettingsSchema>;

/**
 * The keys `terminal.drive` may press after its text, by tmux's own names:
 * the ones a person needs to run and leave programs in a shell.
 */
export const TERMINAL_KEYS = [
  'Enter',
  'Tab',
  'Escape',
  'BSpace',
  'Space',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'C-c',
  'C-d',
  'C-z',
  'C-l',
  'C-a',
  'C-e',
  'C-r',
  'C-u',
  'C-w',
] as const;

/** The most text one `terminal.drive` types. */
export const TERMINAL_TEXT_MAX = 8_192;

/** The most keys one `terminal.drive` presses. */
const TERMINAL_KEYS_MAX = 32;

/** The longest `terminal.drive` waits for its pattern or for quiet, in seconds. */
export const TERMINAL_WAIT_MAX_SECONDS = 60;

/** How many lines above the visible screen `terminal.drive` may read back. */
export const TERMINAL_HISTORY_MAX_LINES = 500;

/**
 * Type into a blank-terminal session (agent `shell`) and read its screen back,
 * for a bot. In order: `text` is typed literally (never read as key names),
 * then each of `keys` is pressed, then the runner waits: until `waitFor` (an
 * RE2 pattern) matches a line of the screen, or for `waitSeconds` when no
 * pattern is given, at most `TERMINAL_WAIT_MAX_SECONDS`; then it captures the
 * visible screen and `history` lines above it. A drive with no text and no keys
 * only reads.
 *
 * The host decides: only a host whose exec policy is `full` takes it, since
 * a shell runs anything. Sent only to a runner whose `hello` named
 * `terminal.drive`; answered by `terminal.screen` with the same `commandId`,
 * or by `command.failed` (`EXEC_006` the host's policy is not `full`,
 * `EXEC_007` the session is not a blank terminal, `SESS_001` not on this
 * host, `INVALID_PATTERN`).
 */
export const terminalDriveSchema = z.object({
  type: z.literal('terminal.drive'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  window: windowIndexSchema.optional(),
  text: z.string().max(TERMINAL_TEXT_MAX).optional(),
  keys: z.array(z.enum(TERMINAL_KEYS)).max(TERMINAL_KEYS_MAX).optional(),
  waitFor: z.string().min(1).max(TERMINAL_WATCH_PATTERN_MAX).optional(),
  waitSeconds: z.number().int().min(0).max(TERMINAL_WAIT_MAX_SECONDS),
  history: z.number().int().min(0).max(TERMINAL_HISTORY_MAX_LINES).optional(),
});

export type TerminalDriveMessage = z.infer<typeof terminalDriveSchema>;

/**
 * What a `terminal.drive` left on the screen. `matched` says whether its
 * `waitFor` matched before the wait ran out (false when it gave none).
 * `screen` is the captured text, its last `TERMINAL_SCREEN_MAX_BYTES` kept.
 */
export const terminalScreenSchema = z.object({
  type: z.literal('terminal.screen'),
  commandId: commandIdSchema,
  screen: z.string(),
  matched: z.boolean(),
  waitedMs: z.number().int().min(0),
});

export type TerminalScreenMessage = z.infer<typeof terminalScreenSchema>;

/** How much of a captured screen `terminal.screen` carries: the last bytes. */
export const TERMINAL_SCREEN_MAX_BYTES = 32_768;

/** What one `computer.act` does before the screen is captured. */
export const COMPUTER_ACTIONS = [
  'screenshot',
  'move',
  'click',
  'double_click',
  'right_click',
  'middle_click',
  'drag',
  'scroll',
  'type',
  'key',
  'wait',
] as const;
export type ComputerAction = (typeof COMPUTER_ACTIONS)[number];

/**
 * One key press of `computer.act`: up to four modifiers, then one key, joined
 * by `+` (`cmd+shift+4`, `ctrl+c`, `enter`). `cmd` is Command on a Mac and
 * Super elsewhere.
 */
export const COMPUTER_KEY_PATTERN =
  /^(?:(?:ctrl|alt|shift|cmd)\+){0,4}(?:[a-z0-9]|f(?:[1-9]|1[0-2])|enter|tab|escape|backspace|delete|space|up|down|left|right|home|end|pageup|pagedown)$/;

/** The most text one `computer.act` types. */
export const COMPUTER_TEXT_MAX = 4_096;

/** The most key presses one `computer.act` makes. */
export const COMPUTER_KEYS_MAX = 16;

/** The longest `computer.act` waits before it captures, in seconds. */
export const COMPUTER_WAIT_MAX_SECONDS = 30;

/** The most notches one `computer.act` scrolls in a direction. */
export const COMPUTER_SCROLL_MAX = 50;

/**
 * The long edge of the image `computer.screen` carries, in pixels. A larger
 * screen is scaled down to it, and the coordinates of `computer.act` are in
 * that image's pixels, so what the model points at is what it saw.
 */
export const COMPUTER_SCREEN_MAX_EDGE = 1_280;

/** The largest image `computer.screen` carries, before base64: it fits one frame. */
export const COMPUTER_SCREENSHOT_MAX_BYTES = 256 * 1024;

// Built per field: a schema used twice is emitted once under `$defs`, where
// the Go emitter has no field path to pick an integer width from.
const computerCoordinate = () => z.number().int().min(0).max(COMPUTER_SCREEN_MAX_EDGE);
const computerScroll = () => z.number().int().min(-COMPUTER_SCROLL_MAX).max(COMPUTER_SCROLL_MAX);

/**
 * Use this host's screen, mouse and keyboard, for a bot.
 * The runner
 * does `action`, lets the screen settle, and answers with what the screen
 * shows:
 *
 * - `screenshot` does nothing first; `wait` waits `seconds`.
 * - `move`, `click`, `double_click`, `right_click` and `middle_click` act at
 *   (`x`, `y`); `drag` presses there and releases at (`toX`, `toY`).
 * - `scroll` turns the wheel at (`x`, `y`): `scrollY` notches down (negative
 *   is up), `scrollX` right (negative is left).
 * - `type` types `text` literally; `key` presses each of `keys` in order.
 *
 * Coordinates are pixels of the last `computer.screen` image, from its top
 * left. The host decides: it acts only when the person there ran `runner
 * computer on`, and only where it has a screen. Sent only to a runner whose
 * `hello` named `computer.use`; answered by `computer.screen` with the same
 * `commandId`, or by `command.failed` (`COMPUTER_001` it is off on this
 * host, `COMPUTER_002` the host has no screen it can use, `COMPUTER_003` the
 * action does not fit, `COMPUTER_004` the screen could not be read or used,
 * `COMPUTER_005` the host's setting cannot be read).
 */
export const computerActSchema = z.object({
  type: z.literal('computer.act'),
  commandId: commandIdSchema,
  action: z.enum(COMPUTER_ACTIONS),
  x: computerCoordinate().optional(),
  y: computerCoordinate().optional(),
  toX: computerCoordinate().optional(),
  toY: computerCoordinate().optional(),
  scrollX: computerScroll().optional(),
  scrollY: computerScroll().optional(),
  text: z.string().min(1).max(COMPUTER_TEXT_MAX).optional(),
  keys: z.array(z.string().regex(COMPUTER_KEY_PATTERN)).min(1).max(COMPUTER_KEYS_MAX).optional(),
  seconds: z.number().int().min(0).max(COMPUTER_WAIT_MAX_SECONDS).optional(),
});

export type ComputerActMessage = z.infer<typeof computerActSchema>;

/** The longest name of the screen a picture is of. */
const COMPUTER_DISPLAY_MAX_CHARS = 64;

/**
 * What the screen showed after a `computer.act`: a JPEG, base64-encoded, of
 * `width` by `height` pixels, its long edge at most `COMPUTER_SCREEN_MAX_EDGE`
 * and its bytes at most `COMPUTER_SCREENSHOT_MAX_BYTES`. `display` names the
 * screen where the host has more than one way to say it (an X display).
 */
export const computerScreenSchema = z.object({
  type: z.literal('computer.screen'),
  commandId: commandIdSchema,
  image: z
    .string()
    .min(1)
    .max(Math.ceil(COMPUTER_SCREENSHOT_MAX_BYTES / 3) * 4),
  width: z.number().int().min(1).max(COMPUTER_SCREEN_MAX_EDGE),
  height: z.number().int().min(1).max(COMPUTER_SCREEN_MAX_EDGE),
  display: z.string().max(COMPUTER_DISPLAY_MAX_CHARS).optional(),
});

export type ComputerScreenMessage = z.infer<typeof computerScreenSchema>;

/** What one `browser.act` does before the page is read. */
export const BROWSER_ACTIONS = [
  'open',
  'read',
  'screenshot',
  'click',
  'type',
  'key',
  'scroll',
  'back',
  'wait',
  'close',
  'handoff',
  'submit',
] as const;
export type BrowserAction = (typeof BROWSER_ACTIONS)[number];

/**
 * The actions a runner that did not name `browser.verified` is still sent:
 * the ones that press, type and go back nothing. It makes none of the checks
 * the rest need (the page state, the consequential controls), so a click
 * there could buy or send unchecked.
 */
export const BROWSER_UNVERIFIED_ACTIONS = [
  'open',
  'read',
  'screenshot',
  'scroll',
  'wait',
  'close',
] as const satisfies readonly BrowserAction[];

/** The longest address `browser.act` opens. */
export const BROWSER_URL_MAX = 2_048;

/** The width and height of the browser's page, in pixels: the picture `browser.page` carries. */
export const BROWSER_VIEWPORT_WIDTH = 1_280;
export const BROWSER_VIEWPORT_HEIGHT = 800;

/** The most elements `browser.page` lists, each with a ref a later `browser.act` may name. */
export const BROWSER_ELEMENTS_MAX = 150;

/** How much of a page's text `browser.page` carries: its first bytes. */
export const BROWSER_TEXT_MAX_BYTES = 24_576;

/** An element's ref in `browser.page`, as a later `browser.act` names it. */
export const BROWSER_REF_PATTERN = /^e[1-9][0-9]{0,3}$/;

/** The page state a `browser.page`'s refs belong to, as a later `browser.act` names it. */
export const BROWSER_SNAPSHOT_PATTERN = /^p[1-9][0-9]{0,8}$/;

/** The most details a `submit` names, each a piece of text the page must still show. */
export const BROWSER_SUBMIT_DETAILS_MAX = 8;

/** The longest detail, button label or confirmation a `submit` names. */
export const BROWSER_SUBMIT_TEXT_MAX = 200;

/** How a `submit` came out: the confirmation shown, or no evidence either way. */
export const BROWSER_SUBMIT_OUTCOMES = ['confirmed', 'unconfirmed'] as const;
export type BrowserSubmitOutcome = (typeof BROWSER_SUBMIT_OUTCOMES)[number];

/**
 * Drive a browser of the bot's own on this host.
 * `browser`
 * names it: one per bot, started on its first `open` with a profile of its
 * own under the runner home, never the person's. The runner does `action`
 * and answers with the page:
 *
 * - `open` goes to `url` (http or https); `back` goes back one page; `close`
 *   ends the browser and answers with no page.
 * - `read` lists the page's elements and text; `screenshot` pictures it;
 *   `wait` waits `seconds` first. Neither changes the page.
 * - `click` clicks the element `ref` names (from the last `browser.page`),
 *   or the point (`x`, `y`) of the last picture.
 * - `type` types `text` into the element `ref` names, or where the focus is;
 *   `key` presses each of `keys`, in `COMPUTER_KEY_PATTERN`'s grammar.
 * - `scroll` turns the wheel `scrollY` notches down (negative is up).
 * - `handoff` gives the browser to the person on the host to sign in: the
 *   runner shows the same profile, at the same page, in a window there, and
 *   refuses every later action with `BROWSER_008` until they close it; the
 *   next action then carries on, headless again, at the page they left.
 *   Nothing they type reaches the link. `BROWSER_009` when the host has no
 *   screen to show it on.
 * - `submit` clicks the consequential control `ref` names, labelled
 *   `label`, only when the page still shows each of `details` (else
 *   `BROWSER_007`, nothing clicked), then waits for `confirm` to show and
 *   answers `submitted`: `confirmed` when it did, `unconfirmed` when it did
 *   not or the page did not settle. It is never retried.
 *
 * `snapshot` names the `browser.page` a `ref` was read from: a ref from
 * another one, or one whose control is no longer the one listed, is refused
 * with `BROWSER_007` and nothing is done. A `click` or `key` that would
 * submit a consequential control is refused with `BROWSER_006`: that is
 * `submit`'s. `handoff`, `submit` and `snapshot` are sent only to a runner
 * whose `hello` named `browser.verified`.
 *
 * `picture` asks for a JPEG of the page with the answer. The host decides:
 * it acts only when the person there ran `runner browser on`, and only where
 * Chrome or Chromium is installed. Sent only to a runner whose `hello` named
 * `browser.use`; answered by `browser.page` with the same `commandId`, or by
 * `command.failed` (`BROWSER_001` it is off on this host, `BROWSER_002` no
 * browser is installed, `BROWSER_003` the action does not fit, `BROWSER_004`
 * the browser or the page failed, `BROWSER_005` the host's setting cannot be
 * read).
 */
export const browserActSchema = z.object({
  type: z.literal('browser.act'),
  commandId: commandIdSchema,
  browser: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  action: z.enum(BROWSER_ACTIONS),
  url: z.string().min(1).max(BROWSER_URL_MAX).optional(),
  ref: z.string().regex(BROWSER_REF_PATTERN).optional(),
  x: z.number().int().min(0).max(BROWSER_VIEWPORT_WIDTH).optional(),
  y: z.number().int().min(0).max(BROWSER_VIEWPORT_HEIGHT).optional(),
  scrollY: z.number().int().min(-COMPUTER_SCROLL_MAX).max(COMPUTER_SCROLL_MAX).optional(),
  text: z.string().min(1).max(COMPUTER_TEXT_MAX).optional(),
  keys: z.array(z.string().regex(COMPUTER_KEY_PATTERN)).min(1).max(COMPUTER_KEYS_MAX).optional(),
  seconds: z.number().int().min(0).max(COMPUTER_WAIT_MAX_SECONDS).optional(),
  picture: z.boolean().optional(),
  snapshot: z.string().regex(BROWSER_SNAPSHOT_PATTERN).optional(),
  label: z.string().min(1).max(BROWSER_SUBMIT_TEXT_MAX).optional(),
  details: z
    .array(z.string().min(1).max(BROWSER_SUBMIT_TEXT_MAX))
    .min(1)
    .max(BROWSER_SUBMIT_DETAILS_MAX)
    .optional(),
  confirm: z.string().min(1).max(BROWSER_SUBMIT_TEXT_MAX).optional(),
});

export type BrowserActMessage = z.infer<typeof browserActSchema>;

/** The most of an element's name, or of what it holds, that a page is read with. */
export const BROWSER_ELEMENT_TEXT_MAX_CHARS = 200;

/** The longest role of an element, and the longest title of a page. */
const BROWSER_ELEMENT_ROLE_MAX_CHARS = 32;
const BROWSER_TITLE_MAX_CHARS = 300;

/** One thing on the page a bot can act on: a link, a button, a field. */
export const browserElementSchema = z.object({
  ref: z.string().regex(BROWSER_REF_PATTERN),
  /** What it is: `link`, `button`, `textbox`, `checkbox`, `select`, … */
  role: z.string().max(BROWSER_ELEMENT_ROLE_MAX_CHARS),
  /** What it says, or what it is labelled. */
  name: z.string().max(BROWSER_ELEMENT_TEXT_MAX_CHARS),
  /** What a field holds now, when it holds something. */
  value: z.string().max(BROWSER_ELEMENT_TEXT_MAX_CHARS).optional(),
  /** It submits something consequential (pays, books, sends, posts): only `submit` clicks it. */
  consequential: z.boolean().optional(),
});

/**
 * The page after a `browser.act`: where it is, what can be acted on, and
 * what it says. `elements` are the visible links, buttons and fields, at most
 * `BROWSER_ELEMENTS_MAX`, each with a `ref` good until the page changes;
 * `text` is the page's visible text, its first `BROWSER_TEXT_MAX_BYTES`, on a
 * `read`. `image` is a base64 JPEG of `BROWSER_VIEWPORT_WIDTH` by
 * `BROWSER_VIEWPORT_HEIGHT` pixels when the act asked for a picture. After
 * `close` only `closed` is set.
 */
export const browserPageSchema = z.object({
  type: z.literal('browser.page'),
  commandId: commandIdSchema,
  url: z.string().max(BROWSER_URL_MAX),
  title: z.string().max(BROWSER_TITLE_MAX_CHARS),
  elements: z.array(browserElementSchema).max(BROWSER_ELEMENTS_MAX).optional(),
  moreElements: z.boolean().optional(),
  text: z.string().optional(),
  textTruncated: z.boolean().optional(),
  image: z
    .string()
    .max(Math.ceil(COMPUTER_SCREENSHOT_MAX_BYTES / 3) * 4)
    .optional(),
  closed: z.boolean().optional(),
  /** The page state `elements`' refs belong to, from a runner that named `browser.verified`. */
  snapshot: z.string().regex(BROWSER_SNAPSHOT_PATTERN).optional(),
  /** After `handoff`: the person on the host has the browser. */
  handedOff: z.boolean().optional(),
  /** After `submit`: whether the page then showed the confirmation. */
  submitted: z.enum(BROWSER_SUBMIT_OUTCOMES).optional(),
});

export type BrowserPageMessage = z.infer<typeof browserPageSchema>;

/**
 * Find folders under one directory by name, for the folder picker's search:
 * a bounded walk, at most `FS_FIND_MAX_DEPTH` levels down, that skips
 * hidden directories and dependency trees and never descends into a git
 * repository, so a repository is found and its insides are not. Absent `path`
 * is the home directory. Sent only to a runner whose `hello` named `fs.find`;
 * answered by `fs.found` with the same `commandId`, or by `command.failed`
 * with the `fs.list` codes for `path`.
 */
export const fsFindSchema = z.object({
  type: z.literal('fs.find'),
  commandId: commandIdSchema,
  /** Matched against each directory's name, without regard to case. */
  query: z.string().min(FS_FIND_MIN_QUERY).max(DIRECTORY_NAME_MAX_CHARS),
  path: hostPathSchema.optional(),
});

export type FsFindMessage = z.infer<typeof fsFindSchema>;

/** How many folders one `fs.found` names at most. */
export const FS_FIND_MAX_RESULTS = 50;

/**
 * The folders whose name holds the query, best first: a name that is the
 * query, then one that starts with it, then the rest, each shallower first.
 * `truncated` says the walk stopped at its budget, so a folder further away
 * may exist.
 */
export const fsFoundSchema = z.object({
  type: z.literal('fs.found'),
  commandId: commandIdSchema,
  /** The directory searched under, absolute and cleaned. */
  path: hostPathSchema,
  home: hostPathSchema,
  entries: z
    .array(
      z.object({
        path: hostPathSchema,
        branch: z.string().min(1).max(FIELD_BOUNDS.gitRef.max).optional(),
      }),
    )
    .max(FS_FIND_MAX_RESULTS),
  truncated: z.boolean().optional(),
});

export type FsFoundMessage = z.infer<typeof fsFoundSchema>;

/**
 * Install a release. The runner still fetches and verifies the signed manifest
 * itself — this asks, it does not hand over a binary, because the release is
 * signed by an offline key and not trusted because the control plane said so.
 *
 * `version` pins the host to that release; absent, the runner installs the
 * newest its channel offers now, skipping the safe window, and stays unpinned,
 * and a host already pinned refuses rather than leave its pin. The console's
 * Update runner sends it absent.
 */
export const hostUpdateSchema = z.object({
  type: z.literal('host.update'),
  commandId: commandIdSchema,
  version: z.string().min(1).max(RUNNER_VERSION_MAX_CHARS).optional(),
  channel: z.string().min(1).max(RELEASE_CHANNEL_MAX_CHARS),
});

export type HostUpdateMessage = z.infer<typeof hostUpdateSchema>;

/**
 * The runner asking for the installation token for one checkout's repository.
 *
 * It rides the link because the token is per session and the link is the only
 * channel already authenticated per host; a second HTTPS path would need a
 * second auth story for nothing.
 */
export const credentialsTokenSchema = z.object({
  type: z.literal('credentials.token'),
  requestId: commandIdSchema,
  sessionId: sessionIdSchema,
  checkoutId: checkoutIdSchema,
  githubRepoId: githubRepoIdSchema,
});

export type CredentialsTokenMessage = z.infer<typeof credentialsTokenSchema>;

/**
 * The control plane's answer, with the token **sealed to the host's public key**
 * so it is never readable off the relay.
 *
 * This is its own type rather than an optional field on the ask. An optional
 * `grant` as a direction flag means every handler branches on `grant == null`,
 * the generated Go gets a pointer, and a confused peer can send a grant on a
 * request or a request shaped like a grant. Both fields here are required,
 * because a grant without them is not a grant.
 */
export const credentialsGrantSchema = z.object({
  type: z.literal('credentials.grant'),
  requestId: commandIdSchema,
  sessionId: sessionIdSchema,
  checkoutId: checkoutIdSchema,
  /** The token, sealed to the host's Ed25519 identity. Base64. */
  sealed: z.base64(),
  expiresAt: wireInstant(),
});

export type CredentialsGrantMessage = z.infer<typeof credentialsGrantSchema>;

/** Drop a token before it expires — a repository left the installation, or the session ended. */
export const credentialsRevokeSchema = z.object({
  type: z.literal('credentials.revoke'),
  requestId: commandIdSchema,
  sessionId: sessionIdSchema,
  checkoutId: checkoutIdSchema,
});

export type CredentialsRevokeMessage = z.infer<typeof credentialsRevokeSchema>;

/**
 * A session's agent asking for a child (`runner sessions run`): the control
 * plane makes the child's row under the parent, on the parent's host, project
 * and owner, and sends the host the child's `session.create`, so the console
 * lists it nested from its first moment. The answer is `session.spawned`, or a
 * `command.failed` with this `requestId` (a parent that is not live on this
 * host, too deep a tree, too many live children).
 *
 * The child runs in `folder` (beside the parent, on its files) or in a
 * worktree of its own of one of the parent's checkouts (`githubRepoId`, cut
 * from `startCommit`, else from `baseBranch`, the parent's own base when
 * absent): exactly one. `startCommit` is the parent's HEAD, which the host's
 * store already holds; `baseBranch` is then still what the child's changes are
 * read against.
 */
export const sessionSpawnSchema = z
  .object({
    type: z.literal('session.spawn'),
    requestId: commandIdSchema,
    parentSessionId: sessionIdSchema,
    agent: protocolAgentSchema,
    prompt: promptTextSchema,
    name: z.string().min(1).max(FIELD_BOUNDS.displayName.max).optional(),
    folder: hostPathSchema.optional(),
    githubRepoId: githubRepoIdSchema.optional(),
    baseBranch: gitRefSchema.optional(),
    startCommit: commitIdSchema.optional(),
    outliveParent: z.boolean(),
    quiet: z.boolean(),
    keep: z.boolean(),
  })
  .refine((message) => (message.folder === undefined) !== (message.githubRepoId === undefined), {
    path: ['folder'],
  })
  .refine((message) => message.baseBranch === undefined || message.githubRepoId !== undefined, {
    path: ['baseBranch'],
  })
  .refine((message) => message.startCommit === undefined || message.githubRepoId !== undefined, {
    path: ['startCommit'],
  });

export type SessionSpawnMessage = z.infer<typeof sessionSpawnSchema>;

/** The control plane's answer to `session.spawn`: the child's id. Its `session.create` follows. */
export const sessionSpawnedSchema = z.object({
  type: z.literal('session.spawned'),
  requestId: commandIdSchema,
  sessionId: sessionIdSchema,
});

export type SessionSpawnedMessage = z.infer<typeof sessionSpawnedSchema>;

// handshake and outcomes

/**
 * The control plane's answer to `hello`, and the first thing the runner reads
 * after sending it. It carries the protocol version the two will speak and the
 * fingerprint of the control plane's signing key, which the runner compares
 * against the one it pinned at registration and refuses on mismatch.
 * A runner below `min_supported` never receives this: it is refused with an
 * `update_required` hint instead.
 */
export const welcomeSchema = z.object({
  type: z.literal('welcome'),
  protocol: z.number().int().min(1),
  keyFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  /** The link's own view of the host, so the runner can log what it is known as. */
  hostId: z.string().min(1).max(HOST_ID_MAX_CHARS),
  /**
   * The reconnect generation, allocated by the control plane per accepted link
   * on this host and bumped on every one. Both peers use this number: the
   * runner drops frames and callbacks from an older epoch, the control plane
   * closes the older socket — so a log line on either side names the same link.
   */
  epoch: z.number().int().min(1),
});

export type WelcomeMessage = z.infer<typeof welcomeSchema>;

/**
 * The runner refused or could not carry out a command. Success is never
 * reported this way — a created session says so with `session.started` in the
 * log, an attachment says so with its first frame — because a command's success
 * is a fact about the session and belongs in its log, while a failure to even
 * try is a fact about this one delivery, which is all a link reply can be.
 */
export const commandFailedSchema = z.object({
  type: z.literal('command.failed'),
  commandId: commandIdSchema,
  code: catalogCodeSchema,
  detail: z.string().max(DETAIL_MAX_CHARS).optional(),
});

export type CommandFailedMessage = z.infer<typeof commandFailedSchema>;

/**
 * The control plane frees an attachment: the browser went away, or the relay
 * is closing. The runner stops the PTY reads and forgets the id; a frame for it
 * that is already in flight is dropped by the receiver.
 */
export const sessionDetachSchema = z.object({
  type: z.literal('session.detach'),
  commandId: commandIdSchema,
  sessionId: sessionIdSchema,
  attachmentId: attachmentIdSchema,
});

export type SessionDetachMessage = z.infer<typeof sessionDetachSchema>;

/**
 * The runner's side of the same fact: the PTY behind an attachment ended
 * (the window closed, tmux exited, the session was killed), so the id is free.
 *
 * `reattach` says that only this attachment ended and its terminal is still
 * there: its keys queued up, or a bug ended it. A browser then attaches again.
 */
export const attachmentClosedSchema = z.object({
  type: z.literal('attachment.closed'),
  attachmentId: attachmentIdSchema,
  reason: z.string().max(REASON_MAX_CHARS).optional(),
  reattach: z.boolean().optional(),
});

export type AttachmentClosedMessage = z.infer<typeof attachmentClosedSchema>;

// the direct path

/**
 * An SDP blob, offer or answer, with every ICE candidate in it (no trickle).
 * A fresh schema per use: one shared instance becomes an unnamed `$defs` entry.
 */
const sdp = () => z.string().min(1).max(SDP_MAX_CHARS);

/**
 * The control plane hands the runner a browser's offer for one attachment it
 * already holds. The runner answers with `attachment.direct.answer` or refuses
 * with `attachment.direct.refused`; either way the attachment keeps streaming
 * on the link until a data channel opens. Sent only to a runner that named the
 * `attachment.direct` capability.
 */
export const attachmentDirectOfferSchema = z.object({
  type: z.literal('attachment.direct.offer'),
  attachmentId: attachmentIdSchema,
  sdp: sdp(),
  /** STUN/TURN URLs the runner gathers candidates with; empty means host candidates only. */
  iceServers: z
    .array(z.string().min(1).max(ICE_SERVER_URL_MAX_CHARS))
    .max(ICE_SERVERS_MAX)
    .default([]),
});

export type AttachmentDirectOfferMessage = z.infer<typeof attachmentDirectOfferSchema>;

/** The runner's answer, with its candidates gathered. */
export const attachmentDirectAnswerSchema = z.object({
  type: z.literal('attachment.direct.answer'),
  attachmentId: attachmentIdSchema,
  sdp: sdp(),
});

export type AttachmentDirectAnswerMessage = z.infer<typeof attachmentDirectAnswerSchema>;

/** The runner will not open a direct path for this attachment; it stays on the link. */
export const attachmentDirectRefusedSchema = z.object({
  type: z.literal('attachment.direct.refused'),
  attachmentId: attachmentIdSchema,
  reason: z.string().max(REASON_MAX_CHARS),
});

export type AttachmentDirectRefusedMessage = z.infer<typeof attachmentDirectRefusedSchema>;

/**
 * Where one direction of an attachment moves to its data channel, as a byte
 * offset into that direction's stream. From the runner it is the output: every
 * PTY byte after `offset` travels on the channel, and the browser reads the
 * relay until it holds `offset` bytes from it. From the control plane it is
 * the input, the browser's count of keystroke bytes it sent on the relay. An
 * offset rather than a marker because the link sends control frames ahead of
 * queued PTY frames, so a marker could overtake the bytes it stands behind.
 */
export const attachmentPathSchema = z.object({
  type: z.literal('attachment.path'),
  attachmentId: attachmentIdSchema,
  offset: z.number().int().min(0),
});

export type AttachmentPathMessage = z.infer<typeof attachmentPathSchema>;

// the chat view (0.7)

/**
 * Entries of a session's agent transcript, for the chat view beside the
 * terminal. The agent still runs in tmux, unmodified, and the terminal is still
 * its interface: this is a second reading of the same conversation, from the
 * file the CLI writes, not a way of driving it.
 *
 * Each entry is one transcript line, compacted on the host and kept as the
 * JSON string it is, because the transcript's shape is the CLI's and changes
 * with its versions: the console reads it, the link only carries it. The
 * first message for an attachment carries `reset` and the history so far;
 * later ones carry what was appended since. Sent only by a runner that named
 * `attachment.chat`, and only while the attachment is open.
 */
export const attachmentChatSchema = z.object({
  type: z.literal('attachment.chat'),
  attachmentId: attachmentIdSchema,
  reset: z.boolean().optional(),
  /**
   * Where the history a `reset` started stands: `more` on each of its
   * batches while more of it is on its way, `end` on the one that reaches
   * the transcript's end, absent on what follows live. A runner that sends
   * neither leaves the console to infer the end from the batches' size and
   * pace, which a slow read (a screenshot's preview) defeats.
   */
  history: z.enum(['more', 'end']).optional(),
  /**
   * Where in the transcript what this attachment has sent starts, as a byte
   * offset: on the batch that carries `reset`, and on the last batch of an
   * older page. Absent, or 0, is the conversation from its first line, with
   * nothing older to ask for (`attachment.chat.older`).
   */
  before: z.number().int().nonnegative().optional(),
  /**
   * The batch is part of a page of older turns asked for with
   * `attachment.chat.older`, not what follows live: `more` while the page is
   * still coming, `end` on its last batch, which carries `before`.
   */
  older: z.enum(['more', 'end']).optional(),
  entries: z.array(z.string().min(1).max(CHAT_ENTRY_MAX_BYTES)).max(CHAT_BATCH_MAX_ENTRIES),
  /**
   * The slash commands the session's project gives its agent, on a batch
   * that carries `reset`. Absent from a runner that predates it, or for an
   * agent it reads none for: the console then offers its built-ins alone.
   */
  commands: z.array(chatCommandSchema).max(CHAT_COMMANDS_MAX).optional(),
});

export type AttachmentChatMessage = z.infer<typeof attachmentChatSchema>;

/**
 * Asks for the turns of an attachment's conversation before `before`, the
 * offset the console holds it from: the reader nears the top of the
 * chat. Answered with `attachment.chat` batches marked `older`. Sent only to
 * a runner that named `attachment.chat.older`.
 */
export const attachmentChatOlderSchema = z.object({
  type: z.literal('attachment.chat.older'),
  attachmentId: attachmentIdSchema,
  before: z.number().int().positive(),
});

export type AttachmentChatOlderMessage = z.infer<typeof attachmentChatOlderSchema>;

/**
 * Asks for the preview of one image an entry of the attachment's chat named.
 * Answered with `attachment.chat.image.data` under the same reference. Sent
 * only to a runner that named `attachment.chat.image`.
 */
export const attachmentChatImageSchema = chatImageRefSchema.extend({
  type: z.literal('attachment.chat.image'),
  attachmentId: attachmentIdSchema,
});

export type AttachmentChatImageMessage = z.infer<typeof attachmentChatImageSchema>;

/**
 * The preview of an image asked for with `attachment.chat.image`: a JPEG, as
 * base64. No `data` says the host has none to show, because the transcript
 * was replaced or the image cannot be read.
 */
export const attachmentChatImageDataSchema = chatImageRefSchema.extend({
  type: z.literal('attachment.chat.image.data'),
  attachmentId: attachmentIdSchema,
  data: z.base64().max(CHAT_IMAGE_MAX_BYTES).optional(),
});

export type AttachmentChatImageDataMessage = z.infer<typeof attachmentChatImageDataSchema>;

/**
 * Asks for up to `lines` lines of an attachment's scrollback, above its
 * screen: a watcher on a read-only share scrolled up. Its wheel never reaches
 * tmux (a read-only client), and tmux's copy mode is the pane's, so scrolling
 * it there would move every reader's view; the console shows this page
 * instead. Answered with `attachment.history.page`. Sent only to a runner
 * that named `attachment.history`.
 */
export const attachmentHistorySchema = z.object({
  type: z.literal('attachment.history'),
  attachmentId: attachmentIdSchema,
  lines: z.number().int().positive().max(ATTACHMENT_HISTORY_MAX_LINES),
});

export type AttachmentHistoryMessage = z.infer<typeof attachmentHistorySchema>;

/**
 * An attachment's scrollback and screen, as `capture-pane -e` reads them:
 * lines with their colours, the screen's last. `truncated` says the text was
 * cut at its start to `ATTACHMENT_HISTORY_MAX_BYTES`. `failed` says the host
 * could not read or send it, so an empty text is not an empty scrollback.
 */
export const attachmentHistoryPageSchema = z.object({
  type: z.literal('attachment.history.page'),
  attachmentId: attachmentIdSchema,
  text: z.string().max(ATTACHMENT_HISTORY_MAX_BYTES),
  truncated: z.boolean().optional(),
  failed: z.boolean().optional(),
});

export type AttachmentHistoryPageMessage = z.infer<typeof attachmentHistoryPageSchema>;

/**
 * How many bytes of an attach's `inputStream` the runner has typed into the
 * pane, over every attachment that carried it: sent once, when the attachment
 * opens. `resumed` is absent when the runner does not know the stream (its
 * first attach, or the runner restarted), and `bytes` is then 0: nobody can
 * say which of the keystrokes sent before arrived.
 */
export const attachmentInputReceivedSchema = z.object({
  type: z.literal('attachment.input.received'),
  attachmentId: attachmentIdSchema,
  bytes: z.number().int().nonnegative(),
  resumed: z.boolean().optional(),
});

export type AttachmentInputReceivedMessage = z.infer<typeof attachmentInputReceivedSchema>;

// the union

/**
 * Every control message on the link, discriminated by `type`.
 *
 * The union spans both directions on purpose: one socket carries both, a
 * reconnect replays in both, and a single union is what lets one JSON Schema —
 * and one set of generated Go structs — describe the wire.
 */
export const protocolMessageSchema = z.discriminatedUnion('type', [
  helloSchema,
  heartbeatSchema,
  hintSchema,
  welcomeSchema,
  commandFailedSchema,
  sessionDetachSchema,
  attachmentClosedSchema,
  eventsAppendSchema,
  eventsAckSchema,
  sessionCreateSchema,
  sessionAttachSchema,
  sessionInputSchema,
  sessionImageSchema,
  attachmentCreditSchema,
  sessionResizeSchema,
  sessionWindowOpenSchema,
  sessionWindowCloseSchema,
  sessionWindowsListSchema,
  sessionWindowsSchema,
  sessionCloseSchema,
  sessionWatchSchema,
  sessionUnwatchSchema,
  sessionStopSchema,
  sessionRestartSchema,
  hostPreflightSchema,
  hostDiagnoseSchema,
  hostDiagnosisSchema,
  hostUpdateSchema,
  credentialsTokenSchema,
  credentialsGrantSchema,
  credentialsRevokeSchema,
  sessionSpawnSchema,
  sessionSpawnedSchema,
  repositoryPrepareSchema,
  fsListSchema,
  fsListingSchema,
  fsFindSchema,
  fsFoundSchema,
  hostExecSchema,
  hostExecResultSchema,
  hostSettingsSetSchema,
  hostSettingsSchema,
  terminalDriveSchema,
  terminalScreenSchema,
  computerActSchema,
  computerScreenSchema,
  browserActSchema,
  browserPageSchema,
  attachmentDirectOfferSchema,
  attachmentDirectAnswerSchema,
  attachmentDirectRefusedSchema,
  attachmentPathSchema,
  attachmentChatSchema,
  attachmentChatOlderSchema,
  attachmentChatImageSchema,
  attachmentChatImageDataSchema,
  attachmentHistorySchema,
  attachmentHistoryPageSchema,
  attachmentInputReceivedSchema,
  deviceAttachSchema,
  deviceInfoSchema,
  deviceInputSchema,
  deviceSelectSchema,
  deviceDetachSchema,
  portListSchema,
  portListingSchema,
  portOpenSchema,
  portOpenedSchema,
  portCloseSchema,
  desktopOpenSchema,
  desktopOpenedSchema,
  desktopControlSchema,
  desktopPointerSchema,
  desktopCloseSchema,
  cloudReplySchema,
  cloudRepliedSchema,
  botTurnSchema,
  botTurnOutputSchema,
  botTurnEndedSchema,
  botTurnStopSchema,
  botHomeBackupSchema,
  botJobEndedSchema,
  botHomeWriteSchema,
  botHomeWrittenSchema,
  botComputerLookSchema,
  botComputerViewSchema,
  botComputerReadSchema,
  botComputerFileSchema,
  botToolListSchema,
  botToolListedSchema,
  botToolCallSchema,
  botToolResultSchema,
  whatsappLinkSchema,
  whatsappUnlinkSchema,
  whatsappStateSchema,
  whatsappMessagesSchema,
  whatsappChatsSchema,
  whatsappIdentitiesSchema,
  whatsappAckSchema,
  whatsappSendSchema,
  whatsappSendVoiceSchema,
  whatsappReactSchema,
  whatsappSentSchema,
  whatsappMediaGetSchema,
  whatsappMediaSchema,
  telegramLinkSchema,
  telegramUnlinkSchema,
  telegramStateSchema,
  telegramMessagesSchema,
  telegramAckSchema,
  telegramSendSchema,
  telegramSentSchema,
  sharedPreviewGetSchema,
  sharedPreviewSchema,
  transcriptReadSchema,
  transcriptPageSchema,
  sessionChangesReadSchema,
  sessionChangesSchema,
]);

export type ProtocolMessage = z.infer<typeof protocolMessageSchema>;

/**
 * Every `type` value the union carries.
 *
 * **Derived, never listed.** The type comes off `ProtocolMessage` and the values
 * come off the union's own members, so a message added above cannot land in one
 * place and not the other.
 */
export type ProtocolMessageType = ProtocolMessage['type'];

export const PROTOCOL_MESSAGE_TYPES: readonly ProtocolMessageType[] =
  protocolMessageSchema.options.map((member) => member.shape.type.value);
