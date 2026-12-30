/**
 * A session's conversation read as a chat:
 * the entries of the agent's own transcript, which the runner follows beside
 * the terminal and the relay hands over as they came (`attachment.chat`), put
 * into turns of typed steps the console can draw as cards.
 *
 * The agent still runs in its terminal, unmodified, and the terminal stays
 * the way to drive it: this is a second reading of the same conversation, so
 * what is read is never sent back: the chat types what a person would
 * (`SessionChat.connect`). The entries keep Claude Code's own
 * transcript names (`type`, `message.content`, `tool_use`, `tool_result`),
 * read loosely, because that shape is the CLI's and moves with its versions;
 * a line this does not recognise is skipped, never an error.
 */

import type { CodingAgentClear } from '@oppenheimer/shared/agents';
import type { ChatCommand } from '@oppenheimer/shared/protocol';
import {
  type ChatAnswer,
  PERMISSION_KEY_GAP_MS,
  pasted,
  permissionChoiceKeys,
  questionPickerOf,
} from '@oppenheimer/shared/sessions';
import { type ChatActivity, sameActivity } from './agent-activity';
import type { ChatAsking } from './agent-screens';
import { pendingQuestion } from './chat-latest';
import {
  type ChatFeedbackAction,
  type ChatFeedbackDraft,
  sameFeedbackDraft,
} from './feedback-draft';
import { type ChatPermissionPrompt, samePermissionPrompt } from './permission-prompt';
import {
  type ChatSharedFile,
  type ChatSharedVisual,
  SHARED_ENTRY,
  sharedFileOf,
  sharedVisualOf,
  VISUAL_ENTRY,
  withSharedFiles,
} from './session-chat-files';
import { FirstLoad, linesToCome, Quiet } from './session-chat-history';
import { HeldQuestion, type QuestionAnswer } from './session-chat-question';
import { AgentRest, endLeftTurns, type TurnEnd } from './session-chat-rest';
import { type ChatSending, SentMessages } from './session-chat-sending';
import { type ChatStart, sameStart } from './session-chat-start';
import { type ChatStatus, STATUS_ENTRY, statusOf } from './session-chat-status';
import { Subagents } from './session-chat-subagents';
import { Transcript } from './session-chat-transcript';
import { sidechainTurns } from './session-chat-turns';
import type { ChatQuestion, ChatTurn } from './session-chat-types';
import { record } from './transcript-values';

/** A message written while the agent worked, waiting for its turn to end. */
export interface ChatQueued {
  id: string;
  text: string;
}

export interface ChatState {
  /** The host follows this session's transcript: a first batch has arrived. */
  available: boolean;
  /**
   * The conversation's history is still arriving on a first load: `turns`
   * stays empty until it has, so the chat draws it once, at its end, rather
   * than every part of it as each lands.
   */
  loading: boolean;
  turns: ChatTurn[];
  /**
   * What the agent said of itself as the conversation started; none until its
   * first line is held (`older`), and for a transcript that does not say.
   */
  start: ChatStart | null;
  /** What waits to be sent, in order; the first goes once the agent settles. */
  queued: readonly ChatQueued[];
  /** What went to the agent and is not in its transcript yet, in the order sent. */
  sending: readonly ChatSending[];
  /** The latest status the host sent, if any. */
  status: ChatStatus | null;
  /** The files the agent shared, in the order they came; each also a step of its turn. */
  files: readonly ChatSharedFile[];
  /**
   * Turns before the first one held, on the host: `more` to ask for
   * (`loadOlder`), `loading` while a page of them is on its way, `none`
   * when the whole conversation is held.
   */
  older: 'none' | 'more' | 'loading';
  /**
   * What the agent says it is doing this moment, off its spinner line on the
   * terminal (`setActivity`); none while it is not working, or while no
   * terminal is drawn to read it from.
   */
  activity: ChatActivity | null;
  /**
   * The next message the agent predicts the person will send, off its input
   * box on the terminal (`setSuggestion`, `readPromptSuggestion`), for the
   * composer to offer: Tab takes it. None while the agent shows none, or
   * while no terminal is drawn to read it from.
   */
  suggestion: string | null;
  /**
   * The feedback report the agent drafted, as the card over the terminal's
   * input box shows it (`setFeedback`, `readFeedbackDraft`), for the chat to
   * offer its keys (`pressFeedback`). None while it shows none, or while no
   * terminal is drawn to read it from.
   */
  feedback: ChatFeedbackDraft | null;
  /**
   * The permission dialog the agent draws before a tool runs, as the
   * terminal under the chat shows it (`setPermission`,
   * `readPermissionPrompt`), for the chat to answer (`answerPermission`).
   * None while it draws none, for an agent whose dialog the console does not
   * read, or while no terminal is drawn to read it from.
   */
  permission: ChatPermissionPrompt | null;
  /**
   * Whether what the chat is connected to can stop the agent's turn: a
   * terminal can (`stopOf`), a Claude Code cloud session's hooks cannot
   * (`connect`). While it cannot, the composer offers no Stop, and a message
   * goes at once rather than waiting in the queue for the turn to end: its
   * source keeps it until the agent takes it.
   */
  interruptible: boolean;
  /**
   * The agent is not up on the terminal yet (`setStarting`). Until it is, the terminal turns the Enter after a message into a line break and
   * the agent finds the words in its prompt, unsent: a message waits in the
   * queue, and files wait to go (`started`). False while no terminal is attached.
   */
  starting: boolean;
  /** The agent's screen ends on a question of its own (`setAsking`): what is sent waits, as while it starts. */
  asking: ChatAsking | null;
  /** An answer waits for a question held back to open: it is not typed yet. */
  answering: boolean;
  /** A message's files are on their way into the prompt (`SessionChat.pastingFiles`). */
  pasting: boolean;
  /**
   * The slash commands the session's project gives its agent, from the
   * host's last reset; null until a host says, and from one that predates
   * them, when the composer offers the agent's built-ins alone.
   */
  commands: readonly ChatCommand[] | null;
}

export interface ChatBatch {
  reset?: boolean;
  /** Where the history a reset started stands: `more` is coming, or this batch is its `end`. */
  history?: 'more' | 'end';
  /**
   * Where in the transcript what the host sent starts: on a reset that sent
   * only the last turns, and on an older page's last batch. Absent or 0, the
   * conversation from its first line.
   */
  before?: number;
  /** Part of an older page asked for (`loadOlder`): `more` is coming, or this batch is its `end`. */
  older?: 'more' | 'end';
  entries: readonly string[];
  /** On a reset: the project's slash commands (`ChatState.commands`). */
  commands?: readonly ChatCommand[];
}

const EMPTY: ChatState = {
  available: false,
  loading: false,
  turns: [],
  start: null,
  queued: [],
  sending: [],
  status: null,
  files: [],
  older: 'none',
  activity: null,
  suggestion: null,
  feedback: null,
  permission: null,
  interruptible: true,
  starting: false,
  asking: null,
  answering: false,
  pasting: false,
  commands: null,
};

/**
 * Whether the agent keeps a message waiting: it is not up yet, or asks
 * something. Another message's files on their way hold one too (`pasting`).
 */
export function holdsMessages(state: Pick<ChatState, 'starting' | 'asking'>): boolean {
  return state.starting || state.asking !== null;
}

/** The key that stops most agents' turns (`stopOf`). */
const ESCAPE = '\u001b';
/** How long the agent's prompt takes the text before Enter submits it. */
const SUBMIT_AFTER_TEXT_MS = 60;
/**
 * How long a key pressed on the drafted-feedback card holds the next one
 * while the card on screen has not moved: long enough for a double click,
 * short enough that a key the card ignored does not leave it dead.
 */
const FEEDBACK_KEY_HOLD_MS = 1500;
/**
 * How long a note waits after the refusal it goes with, where the dialog
 * takes none of its own: the agent closes the dialog and opens its prompt
 * before it can take the words.
 */
const NOTE_AFTER_REFUSAL_MS = 400;
/**
 * How long a queued message that went waits for its turn to show before
 * the next may go: a message that opens no turn (a slash command the CLI
 * answers itself) must not hold the rest of the queue.
 */
const QUEUE_SETTLE_MS = 5000;

/**
 * One attachment's chat: batches in, an immutable `ChatState` out, with a
 * subscription a React store can read (`useSyncExternalStore`), and the way
 * back to the agent, which is its terminal. A reconnect's new attachment
 * sends the history again under a reset, which leaves what is drawn alone
 * where it matches (`Transcript.reset`). Whoever holds the stream
 * feeds it (`apply`) and lends it the stream's input (`connect`); the view
 * reads it and types through it without knowing there is a stream.
 */
export class SessionChat {
  /** When a key last went to the drafted-feedback card whose reading still stands. */
  private feedbackPressedAt: number | null = null;
  private readonly transcript = new Transcript();
  /** The subagents the agent ran, held apart and put into their calls (`turnsOf`). */
  private readonly subagents = new Subagents(sidechainTurns);
  /** A first load's history, held until it has all come (`ChatState.loading`). */
  private readonly firstLoad = new FirstLoad();
  private type: ((data: string, sending?: string) => void) | null = null;
  /** How the agent's prompt is emptied before a message; null for an agent that needs nothing. */
  private clear: CodingAgentClear | null = null;
  /** Every message goes as a bracketed paste, one line too (`connect`). */
  private bracketed = false;
  private stop = ESCAPE;
  private stopAgainMs: number | null = null;
  /**
   * The queued messages (their ids) that do not go by themselves: an upload that
   * failed after they were written left files in the prompt, for a later one to take.
   */
  private behindFiles: ReadonlySet<string> = new Set();
  private readonly question = new HeldQuestion({
    asking: () => this.state.asking,
    busy: () => this.state.pasting || Date.now() < this.typedAt,
    empty: () => {
      if (this.clear) this.type?.(this.clear.keys);
    },
    onWaiting: (answering) => this.publish({ ...this.state, answering }),
  });
  /** When the message being typed is past its Enter, for the next one to start. */
  private typedAt = 0;
  /** Asks the host for the turns before an offset, lent with the input (`connect`). */
  private askOlder: ((before: number) => void) | null = null;
  /** Where in the transcript the lines held start: 0 for its first line. */
  private heldFrom = 0;
  /** The lines of an older page still coming, while one is asked for. */
  private olderLines: string[] | null = null;
  private state: ChatState = EMPTY;
  private readonly listeners = new Set<() => void>();
  /** The last message sent between turns: how many there were, and when. */
  private sentLast: { turns: number; at: number } | null = null;
  /**
   * The turn the queue was started during. Nothing goes until it is in the
   * chat again and has ended: a reconnect replays the history in several
   * batches, and one that ends on an older, settled turn is not the agent
   * being free.
   */
  private queuedDuring: string | null = null;
  private queuedIds = 0;
  /** What was typed and is not in the transcript yet (`ChatState.sending`). */
  private readonly sent = new SentMessages((id) =>
    this.publish({ ...this.state, sending: this.state.sending.filter((held) => held.id !== id) }),
  );
  /** The quiet that ends a first load or a replay that came back short. */
  private readonly quiet = new Quiet();
  /** The agent sitting at its prompt, which ends a turn its transcript left open. */
  private readonly rest = new AgentRest(() => {
    if (this.loading) return;
    this.publish({ ...this.state, turns: this.turnsOf(this.state.files) });
    this.flush();
  });
  /** Why the turn on the screen failed (`setAtRest`). */
  private failure: string | null = null;
  /** The turn the person last pressed Stop in. */
  private stoppedTurn: string | null = null;
  /** How the turns the transcript left open ended, by the turn. */
  private readonly endings = new Map<string, TurnEnd>();
  /** The visuals the agent showed, in the order they came; each a step of its turn. */
  private visuals: readonly ChatSharedVisual[] = [];

  apply(batch: ChatBatch): void {
    if (batch.older) {
      this.takeOlder(batch);
      return;
    }
    // A first load is held back until its history has come, so the chat
    // draws it once, at its end, not each part of a long one in turn.
    this.firstLoad.take(batch, this.transcript.empty);
    const from = batch.before ?? 0;
    let changed = false;
    if (batch.reset) {
      // An older page asked of the attachment before this one never comes.
      this.olderLines = null;
      // A tail is checked against what is held from where it starts, and
      // the turns held before it stay: the held conversation starts at the
      // earlier of the two.
      const held = !this.transcript.empty;
      changed = this.transcript.reset(linesToCome(batch), from > 0);
      // A conversation that starts over takes its subagents with it.
      if (changed) this.subagents.clear();
      this.heldFrom = held && from > 0 ? Math.min(this.heldFrom, from) : from;
    }
    let status = this.state.status;
    let files = this.state.files;
    for (const raw of batch.entries) {
      let entry: unknown;
      try {
        entry = JSON.parse(raw);
      } catch {
        // A line the host sent that is not JSON is the host's bug; skip it.
        continue;
      }
      const type = record(entry)?.type;
      // The status is the latest one, not a line of the conversation.
      if (type === STATUS_ENTRY) status = statusOf(entry);
      else if (type === SHARED_ENTRY) {
        // Each attachment sends every shared file again; one is held once.
        const file = sharedFileOf(entry);
        if (file && !files.some((held) => held.id === file.id)) files = [...files, file];
      } else if (type === VISUAL_ENTRY) {
        // Each attachment sends every visual again, as it does the files; one is held once.
        const visual = sharedVisualOf(entry);
        if (visual && !this.visuals.some((held) => held.id === visual.id)) {
          this.visuals = [...this.visuals, visual];
          changed = true;
        }
      } else {
        const subagent = this.subagents.take(raw, entry);
        if (subagent === null ? this.transcript.take(raw, entry) : subagent) changed = true;
      }
    }
    // A tail that is not where the held conversation goes is a different one.
    if (this.transcript.takeRestarted()) this.heldFrom = from;
    // The history's end, before every line held came again: the transcript
    // is shorter now, without waiting for a quiet to say so.
    if (batch.history === 'end' && this.transcript.settle()) changed = true;
    const commands = batch.reset ? (batch.commands ?? null) : this.state.commands;
    if (changed) this.rest.wait();
    this.publishBatch(changed, status, files, commands);
    this.quiet.watch(this.settleAfter(), this.settled);
    this.flush();
  }

  /**
   * Publishes what a batch changed, once: the turns are built again only
   * when the conversation moved and no first load is holding them back.
   */
  private publishBatch(
    changed: boolean,
    status: ChatStatus | null,
    files: readonly ChatSharedFile[],
    commands: readonly ChatCommand[] | null,
  ): void {
    const was = this.state;
    const redraw =
      !this.loading && (changed || was.loading || !was.available || files !== was.files);
    const older = this.olderState();
    if (
      !redraw &&
      was.available &&
      was.loading === this.loading &&
      was.status === status &&
      was.files === files &&
      was.older === older &&
      was.commands === commands
    ) {
      return;
    }
    this.publish({
      ...was,
      commands,
      available: true,
      loading: this.loading,
      status,
      files,
      older,
      turns: redraw ? this.turnsOf(files) : was.turns,
    });
  }

  private olderState(): ChatState['older'] {
    if (this.olderLines !== null) return 'loading';
    return this.heldFrom > 0 ? 'more' : 'none';
  }

  /**
   * Asks the host for the turns before the first one held, once the reader
   * reaches the top of what is drawn. False when there is nothing older to
   * ask for, a page is already on its way, or nothing is connected to ask.
   */
  loadOlder(): boolean {
    if (!this.askOlder || this.olderLines !== null || this.heldFrom <= 0 || this.loading) {
      return false;
    }
    this.olderLines = [];
    this.askOlder(this.heldFrom);
    this.publish({ ...this.state, older: 'loading' });
    return true;
  }

  /**
   * A batch of the older page asked for: held until its last, then put
   * before the first line held, the conversation read again from there.
   * One that nobody asked for (the attachment that asked is gone) is let go.
   */
  private takeOlder(batch: ChatBatch): void {
    if (this.olderLines === null) return;
    this.olderLines.push(...batch.entries);
    if (batch.older !== 'end') return;
    const lines = this.olderLines.flatMap((raw) => {
      try {
        return [{ raw, entry: JSON.parse(raw) as unknown }];
      } catch {
        return [];
      }
    });
    this.olderLines = null;
    this.heldFrom = batch.before ?? 0;
    const changed = this.transcript.prepend(lines);
    this.publish({
      ...this.state,
      older: this.olderState(),
      turns: changed ? this.turnsOf(this.state.files) : this.state.turns,
    });
  }

  private settleAfter(): number | null {
    return this.firstLoad.settleAfter(this.transcript.replaying);
  }

  /**
   * The history went quiet: a first load is all there, or a replay that
   * stopped short of the lines held says the transcript is shorter now.
   */
  private settled = (): void => {
    const redraw = this.loading || this.transcript.settle();
    this.firstLoad.end();
    if (redraw)
      this.publish({ ...this.state, loading: false, turns: this.turnsOf(this.state.files) });
    this.quiet.watch(this.settleAfter(), this.settled);
    this.flush();
  };

  /** The conversation's turns, with the shared files and visuals placed in them. */
  private turnsOf(files: readonly ChatSharedFile[]): ChatTurn[] {
    const turns = withSharedFiles(
      this.subagents.place(this.transcript.turns(this.heldFrom <= 0)),
      files,
      this.visuals,
    );
    const last = turns.at(-1);
    // Said once: what the screen says later is of the next turn.
    if (this.rest.over && last?.working && this.endings.get(last.id)?.steps !== last.steps.length) {
      this.endings.set(last.id, {
        stopped: this.stoppedTurn === last.id,
        failure: this.failure,
        steps: last.steps.length,
      });
    }
    return endLeftTurns(turns, this.endings, this.rest.over);
  }

  /** A first load is still arriving. */
  private get loading(): boolean {
    return this.firstLoad.loading;
  }

  private publish(state: ChatState): void {
    const sending =
      state.turns !== this.state.turns
        ? this.sent.landed(state.sending, state.turns)
        : state.sending;
    const start =
      state.turns !== this.state.turns
        ? sameStart(state.start, this.heldFrom <= 0 ? this.transcript.start() : null)
        : state.start;
    this.state =
      sending === state.sending && start === state.start ? state : { ...state, sending, start };
    if (this.state.sending.length > 0) this.sent.pace(this.busy());
    for (const listener of this.listeners) listener();
  }

  /** The agent is in a turn: a message now would interrupt the work it is doing. */
  private busy(): boolean {
    return this.state.turns.at(-1)?.working === true;
  }

  /** The next keys are not the prompt's: the agent is not up yet, or asks something. */
  private held(): boolean {
    return holdsMessages(this.state);
  }

  /** A message has to wait: for that, or for files on their way, among whose paths it would land. */
  private waits(): boolean {
    return this.held() || this.state.pasting;
  }

  /**
   * A message from the composer: sent now when the agent is free, queued
   * while it works, to go when its turn ends. Claude Code would queue a
   * message typed mid-turn too, but out of sight; this keeps it in the chat,
   * where it can still be edited, sent now or taken back. One written while
   * the agent starts, asks something or takes another message's files waits
   * there too, and one on the heels of another until that one's turn shows: its
   * Enter could be what answers the first permission of that turn.
   */
  post(message: string): void {
    const text = message.trim();
    if (text === '') return;
    // A source that cannot stop the turn keeps the message itself until the
    // agent takes it, so nothing waits here.
    const { interruptible } = this.state;
    if (!this.waits() && !this.opening() && (!this.busy() || !interruptible)) {
      // A slash command may open no turn, so nothing waits for one.
      if (interruptible && !text.startsWith('/')) this.goes();
      this.send(message);
      return;
    }
    this.queuedIds += 1;
    if (this.state.queued.length === 0) this.queuedDuring = this.state.turns.at(-1)?.id ?? null;
    this.publish({
      ...this.state,
      queued: [...this.state.queued, { id: `queued-${this.queuedIds}`, text: message }],
    });
    if (this.opening()) setTimeout(() => this.flush(), QUEUE_SETTLE_MS);
  }

  /** Notes that a message goes, whose turn is to open before the next one does. */
  private goes(): void {
    this.sentLast = { turns: this.state.turns.length, at: Date.now() };
  }

  /** A message went a moment ago, and its turn has not opened yet. */
  private opening(): boolean {
    const last = this.sentLast;
    return (
      last !== null &&
      this.state.turns.length <= last.turns &&
      Date.now() - last.at < QUEUE_SETTLE_MS
    );
  }

  /** Takes a queued message back, for the composer to edit or to drop; its text, if it was there. */
  unqueue(id: string): string | null {
    const held = this.state.queued.find((queued) => queued.id === id);
    if (!held) return null;
    this.publish({ ...this.state, queued: this.state.queued.filter((queued) => queued !== held) });
    return held.text;
  }

  /** Sends a queued message at once, into the turn under way, as the terminal would take it. */
  sendQueued(id: string): void {
    if (!this.type || this.waits()) return;
    const text = this.unqueue(id);
    if (text !== null) this.send(text);
  }

  /**
   * Sends the first queued message once the agent has settled, and the next
   * only after that one has opened its turn (or `QUEUE_SETTLE_MS`), so two
   * never go into the same moment.
   */
  private flush(): void {
    const next = this.state.queued.find((queued) => !this.behindFiles.has(queued.id));
    if (!next || !this.type || this.waits() || this.busy()) return;
    const rest = this.state.queued.filter((queued) => queued !== next);
    const during = this.queuedDuring;
    if (during && !this.state.turns.some((turn) => turn.id === during)) return;
    this.queuedDuring = null;
    if (this.opening()) return;
    this.goes();
    this.publish({ ...this.state, queued: rest });
    this.send(next.text);
    if (rest.length > 0) setTimeout(() => this.flush(), QUEUE_SETTLE_MS);
  }

  /**
   * The pane that read this chat is gone, and the stream that fed it with
   * it, while the chat is kept for the session's next pane. What was on its
   * way is not waited for: a replay cut short keeps every line held, rather
   * than taking its quiet for a transcript that got shorter, and a first
   * load cut short is dropped, so the next stream loads it whole. Messages
   * queued for the agent go too: they were written in that visit, and
   * typing them in a later one would drive the agent out of sight.
   */
  detach(): void {
    this.quiet.watch(null, this.settled);
    this.transcript.endReplay();
    this.queuedDuring = null;
    this.sentLast = null;
    this.olderLines = null;
    this.sent.drop();
    if (this.loading) {
      this.firstLoad.end();
      this.transcript.reset(false);
      this.subagents.clear();
      this.heldFrom = 0;
      // Still starting: the terminal, whose cleanup is next, says when it no longer is.
      this.publish({
        ...EMPTY,
        starting: this.state.starting,
        asking: this.state.asking,
        pasting: this.state.pasting,
      });
      return;
    }
    const older = this.olderState();
    if (
      this.state.queued.length > 0 ||
      this.state.sending.length > 0 ||
      this.state.older !== older
    ) {
      this.publish({ ...this.state, queued: [], sending: [], older });
    }
  }

  /**
   * Lends the chat a way to type into the session's PTY, and to ask its host
   * for older turns; the function returned takes them back. The Enter that
   * sends a message carries the id of its card (`ChatSending`), for a source
   * that learns the message did not arrive (`unsend`). `interruptible:
   * false` says the source cannot stop a turn (`ChatState.interruptible`).
   * `clear` empties the agent's prompt before a message (`clearOf`, ZCode's
   * Ctrl+U); `bracketed` sends one line as a paste too (`bracketedOf`, agy's);
   * `stop` is the key that stops a turn (`stopOf`, Grok's Ctrl+C), pressed again
   * after `stopAgainMs` (`stopAgainMsOf`, OpenCode's).
   */
  connect(
    type: (data: string, sending?: string) => void,
    askOlder?: (before: number) => void,
    {
      interruptible = true,
      clear,
      bracketed = false,
      stop = ESCAPE,
      stopAgainMs,
    }: {
      interruptible?: boolean;
      clear?: CodingAgentClear;
      bracketed?: boolean;
      stop?: string;
      stopAgainMs?: number;
    } = {},
  ): () => void {
    this.question.drop();
    // Another terminal's prompt has none of them.
    this.behindFiles = new Set();
    this.type = type;
    this.clear = clear ?? null;
    this.bracketed = bracketed;
    this.stop = stop;
    this.stopAgainMs = stopAgainMs ?? null;
    this.askOlder = askOlder ?? null;
    if (this.state.interruptible !== interruptible) this.publish({ ...this.state, interruptible });
    return () => {
      // Only the connection still lent the chat gives it back; a later one
      // keeps what it said.
      if (this.type !== type) return;
      this.type = null;
      this.question.drop();
      if (askOlder && this.askOlder === askOlder) this.askOlder = null;
      if (!this.state.interruptible) this.publish({ ...this.state, interruptible: true });
    };
  }

  /**
   * A message for the agent, typed the way a person would type it into the
   * terminal: a line as it is, several lines as one paste, then Enter. The
   * chat never reaches the agent any way the terminal could not. An agent
   * that reads an Enter right after typed keys as part of a paste (agy) takes
   * every message as a paste, so its end is the brackets', not a timing the
   * network may not keep.
   *
   * `files` says how many of the message's files are already in the prompt
   * (their paths, pasted by the host), so the words may be empty: Enter alone sends
   * the files. Waiting for those paths is the caller's, who sent them.
   * `images` are the ones among them the chat can draw meanwhile.
   */
  send(
    message: string,
    { files = 0, images = [] }: { files?: number; images?: readonly File[] } = {},
  ): void {
    const type = this.type;
    const empty = message.trim() === '';
    const withFiles = files > 0;
    if (!type || (empty && !withFiles)) return;
    this.behindFiles = new Set();
    if (withFiles && !this.busy()) {
      this.goes();
      setTimeout(() => this.flush(), QUEUE_SETTLE_MS);
    }
    const sent = this.startSending(empty ? '' : message, files, images);
    // A prompt can hold text nobody left there (ZCode recalls its last one on
    // an Up arrow, Claude Code takes back a message it was stopped on), which
    // the message would be sent joined to: the clear keys
    // go first, and the words once the agent has acted on them, since words
    // in the same burst land in the prompt it has not emptied yet. Not with
    // files: their paths are already in the prompt, pasted for this message.
    const clear = !empty && !withFiles ? this.clear : null;
    const typeMessage = () => {
      // Several lines go as one paste, so a newline in them is not Enter.
      if (!empty) type(this.bracketed || message.includes('\n') ? pasted(message) : message);
      setTimeout(() => type('\r', sent), SUBMIT_AFTER_TEXT_MS);
    };
    const typeAll = () => {
      if (!clear) return typeMessage();
      type(clear.keys);
      setTimeout(typeMessage, clear.settleMs);
    };
    // Sent on the heels of another, a message waits for that one's Enter:
    // typed before it, the two are one prompt.
    const now = Date.now();
    const wait = Math.max(0, this.typedAt - now);
    this.typedAt = now + wait + (clear?.settleMs ?? 0) + 2 * SUBMIT_AFTER_TEXT_MS;
    if (wait > 0) setTimeout(typeAll, wait);
    else typeAll();
  }

  /**
   * Empties the agent's prompt before the paths of a message's files are
   * pasted into it, as `send` does before words, and after a message still being
   * typed: resolves once the agent has acted on it. False for one whose prompt
   * is left as it is, with the paths an earlier try already put there.
   */
  async emptyPrompt(): Promise<boolean> {
    const wait = Math.max(0, this.typedAt - Date.now());
    if (wait > 0) await new Promise((typed) => setTimeout(typed, wait));
    if (!this.type || !this.clear) return false;
    this.type(this.clear.keys);
    const { settleMs } = this.clear;
    await new Promise((settled) => setTimeout(settled, settleMs));
    return true;
  }

  /** Stops drawing a message as on its way: what it went through says it never arrived. */
  unsend(id: string): void {
    if (!this.state.sending.some((held) => held.id === id)) return;
    this.sent.forget(id);
    this.publish({ ...this.state, sending: this.state.sending.filter((held) => held.id !== id) });
  }

  /**
   * Draws a message just typed until its prompt is in the transcript
   * (`SentMessages`). One typed into a terminal's turn under way goes into
   * that turn, at the agent's next call, so the turn going on lets it go; a
   * source that cannot stop the turn holds it for a prompt of its own. A
   * slash command sent between turns may leave no prompt (`/compact` in
   * Codex), so it goes once the conversation moves on.
   */
  private startSending(text: string, files: number, images: readonly File[]): string {
    const last = this.state.turns.at(-1);
    const into =
      last && (this.busy() ? this.state.interruptible : text.startsWith('/'))
        ? last.steps.length
        : null;
    const sent = this.sent.start(text, last?.id ?? null, { files, images, into });
    this.publish({ ...this.state, sending: [...this.state.sending, sent] });
    return sent.id;
  }

  /**
   * Answers the questions the agent is waiting on (`AskUserQuestion`), with
   * the keys its picker takes, one at a time. `dialog` is the agent whose
   * picker it is (`ChatToolCall.dialog`). False when nothing is connected to
   * type them, a permission dialog is on screen, which would take the keys
   * for its own, or the question cannot be opened (`toQuestion`): the answers
   * were not sent. `onDropped` hears later that they were not after all.
   */
  answer(
    questions: readonly ChatQuestion[],
    answers: readonly ChatAnswer[],
    dialog: string | null,
    onDropped?: QuestionAnswer['onDropped'],
  ): boolean {
    const type = this.type;
    if (!type || this.state.permission) return false;
    const { keys, gapMs } = questionPickerOf(dialog);
    const asked = pendingQuestion(this.state.turns.at(-1))?.id;
    return this.toQuestion({
      stands: () =>
        !this.state.permission && pendingQuestion(this.state.turns.at(-1))?.id === asked,
      onDropped,
      type: () => {
        keys(questions, answers).forEach((key, index) => {
          setTimeout(() => type(key), index * gapMs);
        });
      },
    });
  }

  /**
   * Types an answer to the question on the screen, once it is open
   * (`HeldQuestion`). False when it cannot be: it is held back by a prompt this
   * cannot empty, as on a guest's share, or another answer waits for it.
   */
  private toQuestion(answer: QuestionAnswer): boolean {
    if (this.question.waiting) return false;
    if (this.state.asking !== 'held') {
      answer.type();
      return true;
    }
    return this.clear !== null && this.question.open(answer);
  }

  /**
   * Says that files are being pasted into the prompt, so nothing empties it or
   * is typed into it until the returned function is called. What waited goes
   * after the message the files are for, which is sent as that is called. When
   * that one stopped and `left` files in the prompt, it waits on until a message
   * written later has taken them, or the person sends it.
   */
  pastingFiles(): (left?: boolean) => void {
    this.publish({ ...this.state, pasting: true });
    return (left = false) => {
      if (left) this.behindFiles = new Set(this.state.queued.map(({ id }) => id));
      this.publish({ ...this.state, pasting: false });
      setTimeout(() => this.flush(), 0);
    };
  }

  /**
   * Stops the agent's turn with its own key, as in its terminal, and once more for an
   * agent that asks for it twice, unless the turn or the terminal is gone by then.
   * The same key declines a question, which is opened first when it is held back.
   * False when it was not pressed, as from a source that cannot stop a turn;
   * `onDropped` hears later that it never was.
   */
  interrupt(onDropped?: QuestionAnswer['onDropped']): boolean {
    const type = this.type;
    if (!type || !this.state.interruptible) return false;
    const asked = pendingQuestion(this.state.turns.at(-1))?.id;
    return this.toQuestion({
      stands: () => pendingQuestion(this.state.turns.at(-1))?.id === asked,
      onDropped,
      type: () => {
        const stop = this.stop;
        this.stoppedTurn = this.state.turns.at(-1)?.id ?? null;
        type(stop);
        if (this.stopAgainMs === null) return;
        setTimeout(() => {
          if (this.type === type && this.busy()) type(stop);
        }, this.stopAgainMs);
      },
    });
  }

  /** Whether the agent on the terminal the chat types into is not up yet; what waited for it goes once it is. */
  setStarting(starting: boolean): void {
    if (this.state.starting === starting) return;
    this.publish({ ...this.state, starting });
    this.flush();
  }

  /**
   * Resolves once the agent takes input: at once, unless it is starting or asks something.
   * Not for a question that waits behind the message's own files (`filesIn`):
   * it opens once the message has gone. False when the terminal went away first.
   */
  started({ filesIn = false }: { filesIn?: boolean } = {}): Promise<boolean> {
    const waits = () => this.held() && !(filesIn && this.state.asking === 'held');
    if (!waits()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const off = this.subscribe(() => {
        if (waits()) return;
        off();
        resolve(this.type !== null);
      });
    });
  }

  /**
   * What the agent's spinner line says now, as the terminal under the chat
   * reads it (`readAgentActivity`); none once it is gone. A reading that
   * says what the last one said publishes nothing.
   */
  setActivity(activity: ChatActivity | null): void {
    if (sameActivity(this.state.activity, activity)) return;
    this.publish({ ...this.state, activity });
  }

  /**
   * Whether the agent is back at its prompt, as the terminal under the chat
   * reads it (`readAgentAtRest`), and why the turn on the screen failed, from
   * an agent whose transcript does not say (`readAgentFailure`).
   */
  setAtRest(atRest: boolean, failure: string | null = null): void {
    this.failure = failure;
    this.rest.set(atRest);
  }

  /**
   * What the agent's screen asks (`readAgentAsking`):
   * a message typed then would answer it, so it waits in the queue, and files
   * wait to go, until the person has answered.
   */
  setAsking(asking: ChatAsking | null): void {
    if (this.state.asking === asking) return;
    this.publish({ ...this.state, asking });
    this.question.read();
    this.flush();
  }

  /**
   * The next message the agent suggests now, as the terminal under the chat
   * reads it (`readPromptSuggestion`); none once it is gone. A reading that
   * says what the last one said publishes nothing.
   */
  setSuggestion(suggestion: string | null): void {
    if (this.state.suggestion === suggestion) return;
    this.publish({ ...this.state, suggestion });
  }

  /**
   * The drafted feedback the terminal under the chat shows now
   * (`readFeedbackDraft`); none once it is gone. A reading that says what the
   * last one said publishes nothing.
   */
  setFeedback(feedback: ChatFeedbackDraft | null): void {
    if (sameFeedbackDraft(this.state.feedback, feedback)) return;
    this.feedbackPressedAt = null;
    this.publish({ ...this.state, feedback });
  }

  /**
   * Answers the drafted-feedback card with one of the keys it names, typed
   * as the person would type it in the terminal. False when nothing is
   * connected to type it.
   */
  pressFeedback(action: ChatFeedbackAction): boolean {
    const type = this.type;
    if (!type) return false;
    // The card asks twice on purpose (send, then send without reviewing;
    // dismiss, then turn drafting off): a second press before the screen
    // shows the card's next state would answer a question nobody saw.
    const now = Date.now();
    if (this.feedbackPressedAt !== null && now - this.feedbackPressedAt < FEEDBACK_KEY_HOLD_MS) {
      return false;
    }
    this.feedbackPressedAt = now;
    type(action.key);
    return true;
  }

  /**
   * The permission dialog the terminal under the chat shows now
   * (`readPermissionPrompt`); none once it is gone. A reading that says what
   * the last one said publishes nothing.
   */
  setPermission(permission: ChatPermissionPrompt | null): void {
    if (samePermissionPrompt(this.state.permission, permission)) return;
    this.publish({ ...this.state, permission });
  }

  /**
   * Answers the permission dialog on screen with one of its options, by its
   * index, typed as the person would (`permissionChoiceKeys`), with words of
   * their own where they gave some: in the dialog where it takes them, or
   * else as the next message once the refusal has closed it. False when
   * nothing is connected to type them, or the dialog has moved on since it
   * was shown: an answer is never typed into a dialog nobody saw. `onDropped`
   * hears later that it was not typed after all; false too when the dialog
   * cannot be opened (`toQuestion`).
   */
  answerPermission(
    prompt: ChatPermissionPrompt,
    choice: number,
    note: string | null = null,
    onDropped?: QuestionAnswer['onDropped'],
  ): boolean {
    const type = this.type;
    if (!type || this.state.permission?.id !== prompt.id) return false;
    const keys = permissionChoiceKeys(this.state.permission, choice, note);
    if (keys.length === 0) return false;
    const words = this.state.permission.amendKey === null ? note?.trim() : null;
    return this.toQuestion({
      stands: () => this.state.permission?.id === prompt.id,
      onDropped,
      type: () => {
        keys.forEach((key, index) => {
          setTimeout(() => type(key), index * PERMISSION_KEY_GAP_MS);
        });
        if (!words) return;
        setTimeout(
          // Files that waited for the answer are on their way by now, or not yet.
          () => (this.state.pasting ? this.post(words) : this.send(words)),
          keys.length * PERMISSION_KEY_GAP_MS + NOTE_AFTER_REFUSAL_MS,
        );
      },
    });
  }

  snapshot = (): ChatState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
