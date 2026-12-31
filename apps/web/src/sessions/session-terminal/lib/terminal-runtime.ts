import {
  type ChatFeedbackDraft,
  type ChatPermissionPrompt,
  createResizeCoalescer,
  readAgentAsking,
  type SessionStream,
} from '@oppenheimer/frontend-consumer';
import type { PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import { ClipboardAddon, type IClipboardProvider } from '@xterm/addon-clipboard';
import { FitAddon } from '@xterm/addon-fit';
import { SerializeAddon } from '@xterm/addon-serialize';
import { WebLinksAddon } from '@xterm/addon-web-links';
import type { ILinkHandler } from '@xterm/xterm';
import { type AgentActivityWatch, bindAgentActivity } from './agent-activity';
import { watchAgentStart } from './agent-start';
import { CursorFrames } from './cursor-frames';
import { bindFeedbackDraft } from './feedback-draft';
import { bindPermissionPrompt } from './permission-prompt';
import { bindPromptSuggestion } from './prompt-suggestion';
import { screenRows } from './screen-rows';
import { createSnapshotHandover } from './snapshot-handover';
import { bindTerminalEcho } from './terminal-echo';
import { bindFilePaste } from './terminal-files';
import { classifyKey } from './terminal-keys';
import { bindTerminalRenderer, type TerminalRendererKind } from './terminal-renderer';
import { readUserTurnColors } from './terminal-theme';
import { createThemedTerminal, followAppliedTheme } from './themed-terminal';
import { bindUserTurns } from './user-turns';
import { bindWatcherHistory, type WatcherHistoryState } from './watcher-history';

/** The platform test xterm itself uses to pick its Mac behaviour. */
const IS_MAC = typeof navigator !== 'undefined' && /^Mac/.test(navigator.platform);

export interface SessionTerminalOptions {
  /**
   * The pane shows the agent's window (window 0), whose prompt takes
   * Shift+Enter as a newline. A shell window gets the chord as typed.
   */
  agentWindow?: boolean;
  /**
   * Files were pasted onto the terminal, for the caller to upload to the
   * host (`bindFilePaste`). Without a handler, files are left to xterm,
   * which pastes nothing for them.
   */
  onFiles?: (files: File[]) => void;
  /**
   * The first chunk on this attachment that puts a glyph on the grid; called
   * once. A session is "started" once the host has a tmux session, before the
   * agent has drawn anything (seconds cold, tens on a loaded machine), so the
   * caller uses this to tell a slow start from a broken one.
   */
  onFirstOutput?: () => void;
  /** The agent has drawn its screen and reads what is typed (`watchAgentStart`); called once. */
  onAgentStarted?: () => void;
  /**
   * A watcher's pane, through a read-only share link: xterm takes no input.
   * The relay and the host drop a watcher's keystrokes as well; this only
   * keeps the pane from looking as though typing would do something.
   */
  readOnly?: boolean;
  /**
   * A watcher's scrollback page opened, failed or closed: a read-only pane
   * scrolls back through a page the host reads for it (`bindWatcherHistory`),
   * since its wheel never reaches tmux.
   */
  onHistory?: (state: WatcherHistoryState) => void;
  /**
   * Whether predictive local echo may draw (`typeahead.ts`): the
   * `terminal_typeahead` flag, read through a getter so the flag arriving
   * after mount does not rebuild the terminal. It still draws only once the
   * measured round trip is above 30 ms (`terminal-echo.ts`).
   */
  typeahead?: () => boolean;
  /**
   * The picture this pane showed last time (`terminal-snapshots.ts`), drawn
   * at once so switching back to a session is not an empty grid while the
   * link dials. The first frame from the far end that draws replaces it
   * (`createSnapshotHandover`): tmux's attach redraws the whole screen.
   */
  snapshot?: string;
  /** Hands the pane's picture over as it unmounts, to be the next `snapshot`. */
  keepSnapshot?: (snapshot: string) => void;
  /**
   * What the agent's screen says of its work as it changes, for the chat drawn
   * over the grid (`bindAgentActivity`): its spinner line, whether it is back at
   * its prompt and why its turn failed, and whether it asks something.
   */
  activity?: AgentActivityWatch;
  /**
   * The next message the agent suggests in its input box, for the chat's
   * composer to offer (`bindPromptSuggestion`); none once it is gone.
   */
  onSuggestion?: (suggestion: string | null) => void;
  /**
   * The feedback the agent drafted, off the card over its input box, for the
   * chat to answer (`bindFeedbackDraft`); none once it is gone.
   */
  onFeedback?: (feedback: ChatFeedbackDraft | null) => void;
  /**
   * The permission dialog the agent draws before a tool runs, read with its
   * spec, for the chat to answer (`bindPermissionPrompt`); none once it is
   * gone. Without it, for an agent whose dialog the console does not read,
   * nothing is read.
   */
  permission?: {
    spec: PermissionPromptSpec;
    onPermission: (permission: ChatPermissionPrompt | null) => void;
  };
}

/** How much scrollback a kept picture carries: enough to look like the pane. */
const SNAPSHOT_SCROLLBACK = 1000;

/**
 * One session terminal: xterm.js in `container`, wired to `stream`, until the
 * returned function disposes it. Everything that talks to xterm lives here;
 * the stream is the caller's and this never disposes it.
 *
 * **Nothing moves the picture of the grid.** Claude Code lays its turn out
 * across the whole terminal, so its prompt rests on the last rows; Codex puts
 * its prompt straight after its output, so a short conversation sits at the
 * top. That is ordinary terminal behaviour and Orca's too (it never transforms
 * `.xterm-screen`). Translating the grid down by its empty rows floated Codex
 * under a tall blank band and hid a PTY left at 80x24.
 */
export function mountSessionTerminal(
  container: HTMLElement,
  stream: SessionStream,
  options: SessionTerminalOptions = {},
): () => void {
  const term = createThemedTerminal({
    cursorStyle: 'block',
    // A few thousand lines of build output is the normal case; the runner
    // replays its own tail on attach, so this is only what the tab keeps.
    scrollback: 5000,
    convertEol: false,
    // tmux runs with `mouse on`, so a plain drag is the program's. Shift
    // forces a selection everywhere but macOS, where it is Option.
    macOptionClickForcesSelection: true,
    disableStdin: options.readOnly ?? false,
    linkHandler: osc8Links(container),
  });

  const fit = new FitAddon();
  term.loadAddon(fit);
  const serialize = new SerializeAddon();
  term.loadAddon(serialize);
  // A plain drag is tmux's selection, and tmux hands what it copies to the
  // terminal as OSC 52; without this the highlight copies nothing. A
  // watcher's pane leaves it out: the owner's copies are not theirs.
  if (!options.readOnly) term.loadAddon(new ClipboardAddon(undefined, OSC52_CLIPBOARD));
  // A URL on the grid opens in a new tab on click. xterm's link detection
  // runs whatever mouse mode tmux asked for, so `mouse on` does not hide it.
  term.loadAddon(new WebLinksAddon());

  term.open(container);

  // xterm still calls a write back once disposed, and scrolling then throws:
  // its renderer is gone.
  let disposed = false;
  if (options.snapshot) {
    term.write(options.snapshot, () => {
      if (!disposed) term.scrollToBottom();
    });
  }

  // Every byte the reader sends goes through here: timed, and predicted.
  // The DOM renderer draws until WebGL attaches (`bindTerminalRenderer`).
  let renderer: TerminalRendererKind = 'dom';
  const echo = bindTerminalEcho(term, (data) => stream.send(data), {
    readOnly: options.readOnly ?? false,
    typeahead: options.typeahead ?? (() => false),
    renderer: () => renderer,
  });
  const send = echo.send;

  // The console's keys, decided before xterm encodes them.
  term.attachCustomKeyEventHandler((event) => {
    const verdict = classifyKey(event, {
      hasSelection: term.hasSelection(),
      agentWindow: options.agentWindow ?? false,
      mac: IS_MAC,
    });
    if (verdict.kind === 'terminal') return true;
    if (verdict.kind === 'copy') {
      event.preventDefault();
      copyToClipboard(term.getSelection());
      return false;
    }
    if (verdict.kind === 'selectAll') {
      event.preventDefault();
      term.selectAll();
      return false;
    }
    if (verdict.kind === 'send') {
      // Stops the keypress and the textarea input that would follow.
      event.preventDefault();
      send(verdict.data);
    }
    return false;
  });

  // The reader's messages drawn as the artboard draws them. Only the agent's
  // window: the pointer-on-grey it looks for is Claude Code's.
  const userTurns = options.agentWindow ? bindUserTurns(term, readUserTurnColors) : null;

  const unbindFiles = options.onFiles ? bindFilePaste(container, options.onFiles) : () => {};

  // The wheel scrolls the session, not the program: tmux runs with `mouse on`,
  // so xterm would forward every tick as a mouse report and Codex would move
  // its own cursor instead of the reader scrolling back. The rule is the
  // buffer, not the agent: on the normal buffer the wheel scrolls what was
  // printed; on the alternate buffer it is the program's, since a full-screen
  // application (an editor, a pager, tmux's copy mode) has no scrollback.
  //
  // On the alternate buffer the notches are the program's, but they are not
  // sent one per event. A trackpad emits around a hundred wheel events a
  // second and xterm would report each one separately: a hundred round trips,
  // each making the agent redraw its whole screen (measured: ~1.6KB and ~10ms
  // for one). That is more work per second than a second, so the queue grows
  // and the screen keeps moving after the reader's fingers stop. Batched into
  // one write per frame the notches cost one round trip and one redraw, and
  // the agent still receives every one of them, in order.
  let pendingNotches = 0;
  let wheelCell = { col: 1, row: 1 };
  let wheelFrame: number | null = null;
  const flushNotches = () => {
    wheelFrame = null;
    const notches = pendingNotches;
    pendingNotches = 0;
    if (notches === 0) return;
    // SGR wheel (1006), which is what tmux negotiates and what the measured
    // repaint answered to. The cell is the pointer's, not the origin: a
    // full-screen agent has regions of its own, and a notch reported at 1;1
    // would scroll whichever of them sits in the corner.
    const button = notches < 0 ? 64 : 65;
    const report = `\u001b[<${button};${wheelCell.col};${wheelCell.row}M`;
    send(report.repeat(Math.abs(notches)));
  };

  /** The pointer's cell, 1-based, clamped to the grid. */
  const cellOf = (event: WheelEvent): { col: number; row: number } => {
    const screen = container.querySelector('.xterm-screen');
    const box = (screen ?? container).getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return { col: 1, row: 1 };
    const col = Math.floor(((event.clientX - box.left) / box.width) * term.cols) + 1;
    const row = Math.floor(((event.clientY - box.top) / box.height) * term.rows) + 1;
    return {
      col: Math.min(Math.max(col, 1), term.cols),
      row: Math.min(Math.max(row, 1), term.rows),
    };
  };

  // A watcher's notches up open the pane's scrollback instead: tmux takes no
  // input from it, and its copy mode would move everyone's view.
  const history = options.readOnly
    ? bindWatcherHistory(term, container, stream, (state) => options.onHistory?.(state))
    : null;

  term.attachCustomWheelEventHandler((event) => {
    const lines = wheelLines(event, term.rows);
    if (history && term.buffer.active.type !== 'normal') {
      history.wheel(lines);
      return false;
    }
    if (term.buffer.active.type !== 'normal') {
      // The program's, batched: never xterm's own per-event report.
      if (lines !== 0) {
        wheelCell = cellOf(event);
        pendingNotches += lines;
        wheelFrame ??= requestAnimationFrame(flushNotches);
      }
      return false;
    }
    if (lines !== 0) term.scrollLines(lines);
    // Ours: xterm neither reports it to the program nor scrolls again.
    return false;
  });

  // The grid refits on every frame of a drag; the PTY hears the size once
  // the drag settles.
  const ptySize = createResizeCoalescer((cols, rows) => stream.resize(cols, rows));
  const refit = () => {
    // fit() throws if the pane has no layout yet (a hidden tab, the frame
    // before the shell measures it). There is nothing to fit to, so skip.
    try {
      fit.fit();
    } catch {
      return;
    }
    ptySize.request(term.cols, term.rows);
  };

  // One measurement per paint: a drag and a font arriving collapse into one
  // refit.
  let frame: number | null = null;
  const nextFrame = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      refit();
    });
  };

  // WebGL and the DOM renderer measure cells differently, and a face arriving
  // changes them too: each refits, and the echo redraws on the new cells.
  const unbindRenderer = bindTerminalRenderer(term, (next) => {
    renderer = next;
    echo.repaint();
    nextFrame();
  });

  refit();
  nextFrame();

  const resizeObserver = new ResizeObserver(() => nextFrame());
  resizeObserver.observe(container);

  // Light or dark: the grid follows, and so do what the echo and the user
  // turns paint over it.
  const unfollowTheme = followAppliedTheme(term, () => {
    userTurns?.repaint();
    echo.repaint();
  });

  const cursorFrames = new CursorFrames((data) => term.write(data));
  // Announced from the chunk rather than from the write callback: the reader
  // waits on the far end having something to say, not on the parser draining
  // it. A chunk counts once it carries a glyph (`hasVisibleText`), since an
  // attachment opens with tmux's preamble, which paints nothing.
  let announcedOutput = false;
  const handover = createSnapshotHandover<{ chunk: Uint8Array | string; consumed: () => void }>(
    Boolean(options.snapshot),
    {
      reset: () => term.reset(),
      // xterm's write callback fires once the parser has drained the chunk:
      // that is the moment the bytes are consumed, and the credit goes with it.
      write: ({ chunk, consumed }) => term.write(cursorFrames.frame(chunk), consumed),
    },
  );
  const start = options.onAgentStarted
    ? watchAgentStart(
        options.onAgentStarted,
        () => readAgentAsking(screenRows(term), options.activity?.agent) === null,
      )
    : undefined;
  const offData = stream.onData((chunk, consumed) => {
    echo.received();
    // Scanned only while something waits on it: the scan is not free per frame.
    const visible = (!announcedOutput || handover.holding()) && hasVisibleText(chunk);
    if (!announcedOutput && visible) {
      announcedOutput = true;
      options.onFirstOutput?.();
      start?.drew();
    }
    start?.wrote();
    handover.pass({ chunk, consumed }, visible);
  });
  // The replay a fresh attachment opens with is written into the buffer the
  // same way live output is, and xterm follows output only when the viewport
  // is already at the end — at that moment it sits on line zero. Pinning to
  // the tail when the link reports itself live is what puts a reader at the
  // agent's prompt rather than at the top of a session's history. Scrolling
  // back afterwards is the reader's, and nothing here fights it.
  const offStatus = stream.onStatus((next) => {
    if (next !== 'live') return;
    // The size is otherwise sent once, from the first fit that succeeds, and
    // the first `fit()` throws (the pane has no layout when React attaches the
    // ref). On a local API the attach ticket can land inside that frame: the
    // relay waits two seconds, attaches at 80x24, and the coalescer never
    // resends an unchanged size, so the agent lays its turn out for 24 rows of
    // a taller grid. A reconnect needs this anyway: the relay opens a fresh
    // attachment, which should be at the size the reader is looking at.
    stream.resize(term.cols, term.rows);
    term.scrollToBottom();
  });
  const input = term.onData(send);
  const unbindActivity = options.activity ? bindAgentActivity(term, options.activity) : undefined;
  const unbindSuggestion = options.onSuggestion
    ? bindPromptSuggestion(term, options.onSuggestion)
    : undefined;
  const unbindFeedback = options.onFeedback
    ? bindFeedbackDraft(term, options.onFeedback)
    : undefined;
  const unbindPermission = options.permission
    ? bindPermissionPrompt(term, options.permission.spec, options.permission.onPermission)
    : undefined;

  return () => {
    history?.dispose();
    start?.stop();
    unbindActivity?.();
    unbindSuggestion?.();
    unbindFeedback?.();
    unbindPermission?.();
    if (wheelFrame !== null) cancelAnimationFrame(wheelFrame);
    if (frame !== null) cancelAnimationFrame(frame);
    unbindFiles();
    echo.dispose();
    userTurns?.dispose();
    offData();
    offStatus();
    input.dispose();
    cursorFrames.dispose();
    unbindRenderer();
    unfollowTheme();
    resizeObserver.disconnect();
    ptySize.dispose();
    // A pane that never drew anything has no picture worth keeping. One still
    // showing the picture it opened on hands that back unchanged: xterm parses
    // writes asynchronously, so a pane unmounted straight after mounting
    // (StrictMode does it to every one) would serialize an empty grid over it.
    if (options.keepSnapshot && options.snapshot && handover.holding()) {
      options.keepSnapshot(options.snapshot);
    } else if (options.keepSnapshot && announcedOutput) {
      options.keepSnapshot(serialize.serialize({ scrollback: SNAPSHOT_SCROLLBACK }));
    }
    disposed = true;
    term.dispose();
  };
}

/**
 * The console's own copy: nothing selected copies nothing, and a copy
 * the browser refuses (no clipboard API outside a secure context, a denied
 * permission) is a no-op rather than an error.
 */
function copyToClipboard(text: string) {
  if (!text || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).catch(() => {});
}

/**
 * OSC 52 as the console answers it: a program on the host may write the
 * system clipboard, never read it, since a read would send whatever the
 * reader copied elsewhere back to the host. tmux names no selection, which
 * is the system clipboard too; X11's primary has no browser counterpart.
 * Both answer synchronously: xterm's parser waits on a promise, and a write
 * the browser refuses must not stall the stream.
 */
const OSC52_CLIPBOARD: IClipboardProvider = {
  readText: () => '',
  writeText: (selection, text) => {
    const target: string = selection;
    if (target === '' || target.includes('c')) copyToClipboard(text);
  },
};

/**
 * An OSC 8 hyperlink, as Claude Code prints a Markdown link (`[24093](https://…)`):
 * opened in a new tab on click, as the chat view opens the same link, instead
 * of xterm's `confirm()` before every link. Its text says nothing of where it
 * goes, so hovering it shows the URL, as a link in the chat does. xterm hands
 * over only http(s) links (`allowNonHttpProtocols` is off), so a `file:` or
 * `javascript:` link from the host never reaches this.
 */
function osc8Links(container: HTMLElement): ILinkHandler {
  return {
    activate: (_event, uri) => {
      window.open(uri, '_blank', 'noopener,noreferrer');
    },
    hover: (_event, uri) => {
      container.title = uri;
    },
    leave: () => {
      container.removeAttribute('title');
    },
  };
}

/**
 * A wheel event in rows.
 *
 * `deltaMode` is the browser's unit and all three occur in the wild: pixels
 * from a trackpad, lines from a wheel, pages from some mice and from
 * accessibility settings. A page is capped to the grid so one notch cannot
 * throw a reader further than a screen.
 */
function wheelLines(event: WheelEvent, rows: number): number {
  const perLine = 16;
  switch (event.deltaMode) {
    case WheelEvent.DOM_DELTA_PAGE:
      return Math.trunc(event.deltaY) * Math.max(rows - 1, 1);
    case WheelEvent.DOM_DELTA_LINE:
      return Math.trunc(event.deltaY);
    default:
      return Math.trunc(event.deltaY / perLine);
  }
}

const VISIBLE_TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });

/** The escape grammar, in the order it has to be unwound (see `hasVisibleText`). */
/* biome-ignore-start lint/suspicious/noControlCharactersInRegex: an escape sequence is control characters by definition */
const ESCAPE_PATTERNS = [
  // OSC: ESC ] ... BEL, or ... ST
  /\u001b\][\s\S]*?(?:\u0007|\u001b\\)/g,
  // DCS, SOS, PM, APC: ESC P/X/^/_ ... ST
  /\u001b[P^_X][\s\S]*?(?:\u0007|\u001b\\)/g,
  // CSI: ESC [ parameters intermediates final
  /\u001b\[[0-?]*[ -/]*[@-~]/g,
  // Whatever escape is left is ESC, its intermediates and a final: tmux picks
  // the character set (`ESC ( B`) as it attaches, before anything is drawn.
  /\u001b[ -/]*[\s\S]/g,
  // The C0 controls and DEL.
  /[\u0000-\u001f\u007f]/g,
];
/* biome-ignore-end lint/suspicious/noControlCharactersInRegex: an escape sequence is control characters by definition */

/**
 * Whether a chunk from the far end would put a glyph on the grid: anything
 * left once escape sequences, C0 controls and whitespace are taken out (a
 * cleared screen arrives as spaces and newlines). Deliberately a scan, not a
 * parse: it runs only until the first chunk with text, and an escape it fails
 * to recognise can only make it answer late, which is the safe way to be
 * wrong.
 */
export function hasVisibleText(chunk: string | Uint8Array): boolean {
  // The stream hands over whatever the socket carried; a binary frame is
  // decoded loosely here because this only has to decide "is there a glyph",
  // and a multi-byte character split across two chunks still answers yes on
  // one of them.
  const text = typeof chunk === 'string' ? chunk : VISIBLE_TEXT_DECODER.decode(chunk);
  // Taken off in the order the grammar nests: the string-terminated forms
  // first, because their payload may contain anything, then CSI, which ends at
  // its final byte and *not* at the next escape — reading it as "up to the
  // next ESC" swallowed the text after a colour change, which is most of what
  // an agent prints.
  let withoutEscapes = text;
  for (const pattern of ESCAPE_PATTERNS) withoutEscapes = withoutEscapes.replace(pattern, '');
  return withoutEscapes.trim().length > 0;
}
