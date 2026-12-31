import { z } from 'zod';
import { chatCommandSchema } from './chat-command.js';
import { chatImageRefSchema } from './chat-image.js';
import {
  DEVICE_CHOICES_MAX,
  DEVICE_NAME_MAX_CHARS,
  DEVICE_SERIAL_MAX_CHARS,
  DEVICE_TEXT_MAX_CHARS,
  deviceChoiceSchema,
  deviceSwipeDurationSchema,
} from './devices.js';
import { wireStreamId } from './formats.js';
import { DETAIL_MAX_CHARS, REASON_MAX_CHARS } from './free-text.js';
import { attachTicketHintSchema } from './hint.js';
import {
  ATTACHMENT_HISTORY_MAX_BYTES,
  ATTACHMENT_HISTORY_MAX_LINES,
  CHAT_BATCH_MAX_ENTRIES,
  CHAT_COMMANDS_MAX,
  CHAT_ENTRY_MAX_BYTES,
  CHAT_IMAGE_MAX_BYTES,
  DEVICE_BUTTONS,
  DEVICE_INPUT_KINDS,
  DEVICE_KEYS,
} from './link.js';
import {
  catalogCodeSchema,
  HOST_ID_MAX_CHARS,
  ICE_SERVER_URL_MAX_CHARS,
  ICE_SERVERS_MAX,
  SDP_MAX_CHARS,
  TERMINAL_CELLS_MAX,
} from './primitives.js';

/**
 * The browser attach socket's control vocabulary — the second of the two
 * sockets, and deliberately not the runner link's: one socket per attachment,
 * so no attachment id travels in a frame, and a PTY read reaches the terminal
 * as a bare binary frame.
 *
 * Binary frames: control plane → browser is PTY output, browser → control plane
 * is keystrokes. Text frames are the JSON below, and nothing else.
 */

/** The viewport, sent once on open (before the attach is dispatched) and on every change. */
export const attachResizeSchema = z.object({
  type: z.literal('resize'),
  cols: z.number().int().min(1).max(TERMINAL_CELLS_MAX),
  rows: z.number().int().min(1).max(TERMINAL_CELLS_MAX),
  /**
   * This browser can ask for a chat's older turns (`chat.older`), so its
   * host may send the conversation tail first. Read off the resize that
   * starts the attach; absent, the host sends the whole history, as it does
   * to a console that predates it.
   */
  chatTail: z.boolean().optional(),
  /**
   * This browser asks for a chat's images as it draws them (`chat.image`), so
   * its host may name them instead of sending their previews. Read off the
   * resize that starts the attach; absent, the previews come in the entries.
   */
  chatImages: z.boolean().optional(),
  /**
   * This browser's name for everything this terminal types, the same on every
   * reconnect. Read off the resize that starts the attach, and relayed as
   * `session.attach`'s `inputStream`.
   */
  inputStream: wireStreamId().optional(),
});

/** Bytes the terminal consumed, relayed to the runner as `attachment.credit`. */
export const attachCreditSchema = z.object({
  type: z.literal('credit'),
  bytes: z.number().int().positive(),
});

/**
 * The browser's WebRTC offer for this attachment, with every candidate in
 * it. Sent only after `attached` carried `direct`.
 */
export const attachDirectOfferSchema = z.object({
  type: z.literal('direct.offer'),
  sdp: z.string().min(1).max(SDP_MAX_CHARS),
});

/**
 * The browser's input moves to the data channel after `offset` keystroke
 * bytes sent on this socket (`attachment.path` on the link). In the other
 * direction, the runner's output moves after `offset` PTY bytes.
 */
export const attachDirectPathSchema = z.object({
  type: z.literal('direct.path'),
  offset: z.number().int().min(0),
});

const devicePoint = () => z.number().min(0).max(1);

/**
 * A gesture or key for the session's device, on a device attachment (a
 * ticket minted with `target: 'device'`). Relayed as `device.input`, whose
 * fields it has; the runner applies it to the session's own device.
 */
export const attachDeviceInputSchema = z.object({
  type: z.literal('device.input'),
  kind: z.enum(DEVICE_INPUT_KINDS),
  x: devicePoint().optional(),
  y: devicePoint().optional(),
  toX: devicePoint().optional(),
  toY: devicePoint().optional(),
  durationMs: deviceSwipeDurationSchema().optional(),
  momentum: z.boolean().optional(),
  text: z.string().min(1).max(DEVICE_TEXT_MAX_CHARS).optional(),
  key: z.enum(DEVICE_KEYS).optional(),
  button: z.enum(DEVICE_BUTTONS).optional(),
});

export type AttachDeviceInput = Omit<z.infer<typeof attachDeviceInputSchema>, 'type'>;

/**
 * Move the session onto another of its host's devices, one the last `device`
 * listed as free. Relayed as `device.select`; a read-only share's is dropped.
 */
export const attachDeviceSelectSchema = z.object({
  type: z.literal('device.select'),
  serial: z.string().min(1).max(DEVICE_SERIAL_MAX_CHARS),
});

/**
 * The turns of the chat before `before`, the offset the console holds its
 * conversation from (`chat`'s `before`): the reader nears its top.
 * Relayed as `attachment.chat.older`; answered with `chat` batches marked
 * `older`.
 */
export const attachChatOlderSchema = z.object({
  type: z.literal('chat.older'),
  before: z.number().int().positive(),
});

/**
 * The preview of one image an entry of the chat named (`ref`). Relayed as
 * `attachment.chat.image`; answered with `chat.image.data`.
 */
export const attachChatImageSchema = chatImageRefSchema.extend({
  type: z.literal('chat.image'),
});

/**
 * Up to `lines` lines of the terminal's scrollback, for a watcher on a
 * read-only share who scrolled up: its wheel never reaches tmux. Relayed as
 * `attachment.history`; answered with `history`.
 */
export const attachHistoryAskSchema = z.object({
  type: z.literal('history.ask'),
  lines: z.number().int().positive().max(ATTACHMENT_HISTORY_MAX_LINES),
});

/**
 * On a desktop socket (a ticket from `POST /hosts/{id}/desktop-ticket`), the
 * reader takes control of the host's desktop or goes back to watching.
 * Relayed as `desktop.control`. Binary frames on that socket are RFB, both
 * ways.
 */
export const attachDesktopControlSchema = z.object({
  type: z.literal('desktop.control'),
  control: z.boolean(),
});

export const attachClientMessageSchema = z.discriminatedUnion('type', [
  attachResizeSchema,
  attachCreditSchema,
  attachDirectOfferSchema,
  attachDirectPathSchema,
  attachDeviceInputSchema,
  attachDeviceSelectSchema,
  attachChatOlderSchema,
  attachChatImageSchema,
  attachHistoryAskSchema,
  attachDesktopControlSchema,
]);

export type AttachClientMessage = z.infer<typeof attachClientMessageSchema>;

/** The runner has been told to attach; PTY frames follow. */
export const attachAttachedSchema = z.object({
  type: z.literal('attached'),
  window: z.number().int().min(0),
  /**
   * Present when this attachment may move to a direct path: the host can
   * answer, and the relay allows it for this audience. The ICE servers are the
   * ones the browser's peer connection gathers with.
   */
  direct: z
    .object({
      iceServers: z.array(z.string().min(1).max(ICE_SERVER_URL_MAX_CHARS)).max(ICE_SERVERS_MAX),
      /**
       * The host the channel will reach, which is what the browser pins the
       * host's key under (`31`). Without it the browser takes no direct
       * path: it cannot tell a new host from a changed key.
       */
      hostId: z.string().min(1).max(HOST_ID_MAX_CHARS).optional(),
    })
    .optional(),
  /**
   * Present when the host answers `history.ask` (its runner names
   * `attachment.history`). Absent, a watcher's ask would go nowhere, so the
   * console does not make one and says nothing failed.
   */
  history: z.literal(true).optional(),
  /**
   * Present when the host will say how much of this browser's `inputStream`
   * it has typed (`input.received`): keystrokes wait for that, so what a lost
   * connection swallowed goes first. Absent, they are sent at once.
   */
  input: z.literal(true).optional(),
});

/** The runner's answer to `direct.offer`. */
export const attachDirectAnswerSchema = z.object({
  type: z.literal('direct.answer'),
  sdp: z.string().min(1).max(SDP_MAX_CHARS),
});

/** No direct path for this attachment; it stays on this socket. */
export const attachDirectUnavailableSchema = z.object({
  type: z.literal('direct.unavailable'),
  reason: z.string().max(REASON_MAX_CHARS),
});

/** A hint, in the attach ticket's vocabulary — `host_offline` is the one that matters here. */
export const attachHintSchema = attachTicketHintSchema.extend({
  type: z.literal('hint'),
});

/** The runner refused the attach (`command.failed`), with its catalog code. */
export const attachRefusedSchema = z.object({
  type: z.literal('refused'),
  code: catalogCodeSchema,
  detail: z.string().max(DETAIL_MAX_CHARS).optional(),
});

/**
 * The relay is about to close this socket for a reason no reconnect can
 * change: the ticket was not honoured, the person is no longer a member, or
 * the session is stopped or resolved. It is sent on an *established* socket
 * before the close, because a browser's WebSocket cannot see the status of a
 * refused upgrade — it sees 1006 and would retry.
 */
export const attachClosedSchema = z.object({
  type: z.literal('closed'),
  reason: z.enum(['unauthorized', 'forbidden', 'stopped', 'resolved', 'missing']),
});

/**
 * The runner's `attachment.chat`, relayed as it came: entries of the agent's
 * transcript for the chat view beside the terminal. `reset` starts the history
 * over (the first message, or a transcript that was replaced).
 */
export const attachChatSchema = z.object({
  type: z.literal('chat'),
  reset: z.boolean().optional(),
  /** The runner's `history`: `more` while the history is still coming, `end` on its last batch. */
  history: z.enum(['more', 'end']).optional(),
  /** The runner's `before`: where what was sent starts; absent or 0, nothing older to ask for. */
  before: z.number().int().nonnegative().optional(),
  /** The runner's `older`: a page asked for with `chat.older`, `end` on its last batch. */
  older: z.enum(['more', 'end']).optional(),
  entries: z.array(z.string().min(1).max(CHAT_ENTRY_MAX_BYTES)).max(CHAT_BATCH_MAX_ENTRIES),
  /** The runner's `commands`: the project's slash commands, on a `reset`. */
  commands: z.array(chatCommandSchema).max(CHAT_COMMANDS_MAX).optional(),
});

/**
 * The runner's `attachment.chat.image.data`, relayed as it came: the JPEG
 * preview asked for with `chat.image`, or no `data` when the host has none.
 */
export const attachChatImageDataSchema = chatImageRefSchema.extend({
  type: z.literal('chat.image.data'),
  data: z.base64().max(CHAT_IMAGE_MAX_BYTES).optional(),
});

/**
 * The runner's `attachment.history.page`, relayed as it came: the pane's
 * scrollback and screen with their colours, the screen's lines last, or
 * `failed` when the host could not read it.
 */
export const attachHistorySchema = z.object({
  type: z.literal('history'),
  text: z.string().max(ATTACHMENT_HISTORY_MAX_BYTES),
  truncated: z.boolean().optional(),
  failed: z.boolean().optional(),
});

/**
 * The runner's `attachment.input.received`, relayed as it came: how many
 * bytes of this browser's `inputStream` were typed into the terminal.
 */
export const attachInputReceivedSchema = z.object({
  type: z.literal('input.received'),
  bytes: z.number().int().nonnegative(),
  resumed: z.boolean().optional(),
});

/**
 * On a device attachment, which device the session has: the runner's
 * `device.info`, again after each `device.select`. JPEG frames of its screen
 * follow as binary frames, each one whole image, and the browser credits each
 * one's bytes once it is drawn. `devices` is what the reader may pick from;
 * absent, the host cannot move the session.
 */
export const attachDeviceSchema = z.object({
  type: z.literal('device'),
  serial: z.string().min(1).max(DEVICE_SERIAL_MAX_CHARS),
  name: z.string().min(1).max(DEVICE_NAME_MAX_CHARS),
  platform: z.enum(['android', 'ios']),
  devices: z.array(deviceChoiceSchema).max(DEVICE_CHOICES_MAX).optional(),
});

/**
 * On a desktop socket, the runner reached the host's desktop and
 * authenticated with it (`desktop.opened`): RFB follows as binary frames,
 * starting with the server's version, and asks the browser for no password.
 * Sent again after each `desktop.control`, with whether the reader now
 * controls it.
 */
export const attachDesktopSchema = z.object({
  type: z.literal('desktop'),
  control: z.boolean(),
});

/**
 * On a desktop socket, where the host's pointer is: the runner's
 * `desktop.pointer`, relayed while the reader only watches. `x` and `y` are
 * in the host's screen units on a screen `width` by `height` of them; the
 * console scales them onto the framebuffer it draws.
 */
export const attachPointerSchema = z.object({
  type: z.literal('pointer'),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const attachServerMessageSchema = z.discriminatedUnion('type', [
  attachAttachedSchema,
  attachHintSchema,
  attachRefusedSchema,
  attachClosedSchema,
  attachDirectAnswerSchema,
  attachDirectUnavailableSchema,
  attachDirectPathSchema,
  attachChatSchema,
  attachChatImageDataSchema,
  attachHistorySchema,
  attachInputReceivedSchema,
  attachDeviceSchema,
  attachDesktopSchema,
  attachPointerSchema,
]);

export type AttachServerMessage = z.infer<typeof attachServerMessageSchema>;

/**
 * Close codes the relay uses on the attach socket. They are in the private
 * range so a proxy never invents one, and each names a reason the console can
 * render without parsing a string.
 */
export const ATTACH_CLOSE_CODES = Object.freeze({
  /** No ticket, an unknown ticket, or one already redeemed. */
  UNAUTHORIZED: 4401,
  /** The person is no longer a member of the session's workspace. */
  FORBIDDEN: 4403,
  /** The session is gone or resolved; nothing will attach again. */
  SESSION_UNAVAILABLE: 4404,
  /** The session is stopped: tmux is gone, the checkouts are kept, Restart applies. */
  SESSION_STOPPED: 4410,
  /** The host holds no link right now; `host_offline` was sent first. */
  HOST_OFFLINE: 4503,
  /** The runner refused the attach; `refused` was sent first. */
  REFUSED: 4409,
  /** The runner's link dropped while attached. */
  LINK_LOST: 4504,
  /** The host closed this attachment and the terminal is still there: attach again. */
  REATTACH: 4505,
});
