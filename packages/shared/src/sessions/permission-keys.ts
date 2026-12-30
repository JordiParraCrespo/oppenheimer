import type { CodingAgentId } from '../agents/catalog.js';
import { pasted } from './question-keys.js';

/**
 * The permission dialog an agent draws before a tool runs ("Do you want to
 * proceed?"), as data per agent: how its question reads, what each of its
 * options does, and the keys that answer it the way a person would at the
 * terminal. The console reads the dialog off the screen with this
 * (`readPermissionPrompt` in the consumer package) and types the keys the
 * person's pick comes to (`permissionChoiceKeys`). An agent with no entry
 * draws no dialog the console answers: its chat says it waits, as before.
 */

/**
 * What an option does: run the tool this once; run it and stop asking for
 * its kind; refuse it and stop the turn; refuse it and let the agent go on
 * (`decline`); go back to the dialog before (`back`); or switch a mode for the
 * whole session (`mode`), which the card leaves to the terminal.
 */
export type PermissionChoiceKind = 'once' | 'always' | 'deny' | 'decline' | 'back' | 'mode';

/** One option the dialog may offer, told by its label. */
export interface PermissionChoiceRule {
  kind: PermissionChoiceKind;
  label: RegExp;
  /** The key bound to it; none picks it by its number, or by the arrows in a row (`across`) or a list with no numbers (`box.stacked`). */
  key?: string;
}

/** How one agent's permission dialog reads and is answered. */
export interface PermissionPromptSpec {
  /** Its question, the line right over the options. */
  titles: readonly RegExp[];
  /** Its options, the first rule that matches a label telling what it does. */
  choices: readonly PermissionChoiceRule[];
  /**
   * The words its footer says when the option under the cursor takes a note
   * of the person's own (`Tab to amend`), and the key that opens it; none
   * when it never does. Without it, a note follows a refusal as the next
   * message.
   */
  amend: { hint: RegExp; key: string } | null;
  /** A note goes into the dialog's field as one paste, not as typed keys (`pasted`). */
  pastesNote?: boolean;
  /**
   * Where it says what it asks about: over its question, up to the rule
   * across the screen (Claude Code), or between its question and its
   * options (Codex).
   */
  detailAt: 'above' | 'below';
  /** Lines in that place that say nothing about the call (a tip). */
  noise?: RegExp;
  /**
   * What kind of thing it asks is the line over the rule across the screen,
   * not the first one under it (Antigravity's `Command`).
   */
  headOverRule?: boolean;
  /** A label too long for its row goes on at the screen's left edge, not under its start. */
  flushLabels?: boolean;
  /** The options are one row, picked with the arrows and Enter, not a numbered list. */
  across?: {
    /** The hint of the arrows, on the options' row or under it: what tells the row from words. */
    hint: RegExp;
    /** A line of the column the agent draws beside its dialog on a wide screen, which is cut off. */
    beside: RegExp;
    /** The rows it is drawn in at most, its own blank ones too: one that tall may leave out its last lines. */
    rows: number;
  };
  /**
   * The row it opens on, where no rule stands over it, how that row ends, and
   * a row it wrapped onto (Qwen Code's `? Shell rm -r build (Clean up) ←`).
   */
  opens?: { first: RegExp; last: RegExp; wrapped: RegExp };
  /**
   * The options are radio buttons under a bar, each picked by the key drawn
   * before it, `keys` being the footer that says they take one (Grok's
   * `2/4:select`). Its title is the agent's own words, so `titles` is empty.
   */
  radio?: { keys: RegExp };
  /** The titles of a dialog that a choice in the one before opened: it asks about that choice. */
  steps?: readonly RegExp[];
  /** A step that is only a field for the person's words: `send` refuses with them, or without, and `back` leaves it. */
  noteStep?: { title: RegExp; hint: RegExp; send: string; back: string };
  /** The line it draws for the lines of a long command it leaves out, their count in its group. */
  hidden?: RegExp;
  /** The line that stands for the last lines of a long command, which it leaves out. */
  leftOut?: RegExp;
  /** It draws only the start of a long command. */
  startsOnly?: boolean;
  /** The dialog is a box, its options inside it (Hermes, ZCode). */
  box?: {
    /** Its options have no number: the arrows and Enter pick one, and a digit does nothing. */
    stacked: boolean;
    /** The line that closes it: under its options in the box, or right under the box. */
    foot: RegExp;
    /** What it puts at the end of what it asks about when it left out the rest. */
    more: RegExp;
    /** How many cells of it are drawn before that, where a whole one could end the same way: a wide character is two. */
    cutAt?: number;
    /** The lines under what it asks about that say what "always" would allow. */
    scope?: RegExp;
  };
}

const TAB = '\t';
const ENTER = '\r';
const ESCAPE = '\u001b';
const RIGHT = '\u001b[C';
const LEFT = '\u001b[D';
const DOWN = '\u001b[B';
const UP = '\u001b[A';

/**
 * Claude Code 2.1.331, watched in tmux (default permission mode, a Bash
 * command, an Edit, a Write, a WebFetch). Its dialog is a numbered list, the
 * cursor (`❯`) on 1 as it opens; a digit picks its option and sends it at
 * once. A Bash command offers `1. Yes`, `2. Yes, and don't ask again for
 * <rule> in <dir>`, `3. Yes, and switch to auto mode · …`, `4. No`; an edit
 * or a write `1. Yes`, `2. Yes, and switch to accept edits (…) for this
 * session (shift+tab)`, `3. No`; a fetch `1. Yes`, `2. Yes, and don't ask
 * again for <domain>`, `3. No, and tell Claude what to do differently (esc)`.
 * Where the footer says `Esc to cancel · Tab to amend`, Tab on the option
 * under the cursor turns it into a field (`No, and tell Claude what to do
 * differently`, `Yes, and tell Claude what to do next`): the words, then
 * Enter, send the choice with them. Esc refuses and stops the turn.
 */
const CLAUDE_CODE: PermissionPromptSpec = {
  titles: [/^Do you want to\b.*\?$/],
  choices: [
    { kind: 'once', label: /^Yes(?:, and tell Claude what to do next)?$/ },
    { kind: 'mode', label: /^Yes, and switch to auto mode\b/ },
    { kind: 'always', label: /^Yes, (?:and )?(?:don['’]t ask again|allow all|always allow)\b/ },
    { kind: 'always', label: /^Yes, and switch to accept edits\b/ },
    { kind: 'deny', label: /^No\b/ },
  ],
  amend: { hint: /\bTab to amend\b/, key: TAB },
  detailAt: 'above',
  noise: /^Tip:/,
};

/**
 * Codex 0.172.0, read off its TUI's source (`bottom_pane/approval_overlay.rs`
 * and the approval keymap's defaults in `keymap.rs`); the command dialog was
 * watched live in 0.180.0 (`y`, `n`). Each option is bound to a letter that
 * answers at once: `y` Yes, proceed; `a` for this command (these files, this
 * host) for the session; `p` for commands that start with a prefix, or a host
 * from now on; `d` No, continue without running it (or block the host); `n`
 * (and Esc) No, and tell Codex what to do differently, which ends the turn.
 * It takes no note in the dialog.
 */
const CODEX: PermissionPromptSpec = {
  titles: [
    /^Would you like to (?:run the following command|make the following edits|grant these permissions)\?$/,
    /^Do you want to approve network access to\b.*\?$/,
  ],
  choices: [
    { kind: 'once', label: /^Yes, (?:proceed|just this once)\b/, key: 'y' },
    {
      kind: 'always',
      label: /^Yes, and don['’]t ask again for commands that start with\b/,
      key: 'p',
    },
    { kind: 'always', label: /^Yes, and allow this host in the future\b/, key: 'p' },
    { kind: 'always', label: /^Yes, and (?:don['’]t ask again|allow)\b/, key: 'a' },
    {
      kind: 'decline',
      label: /^No, (?:continue without running it|and block this host)\b/,
      key: 'd',
    },
    { kind: 'deny', label: /^No, and tell Codex what to do differently\b/, key: 'n' },
  ],
  amend: null,
  detailAt: 'below',
};

/**
 * Antigravity (`agy`) 1.6.4, watched in tmux (a command, a file outside the
 * workspace). A numbered list like Claude Code's, where a digit answers at
 * once: `1. Yes, run command`, `2. Yes, and always allow in this conversation
 * for commands that start with '…'`, `3. Yes, and always allow for commands
 * that start with '…' (Persist to settings.json)`, `4. No, cancel`, which ends
 * the turn. With the cursor on No it adds two that always refuse, left to the
 * terminal. `tab Amend` opens a field on the option under the cursor, whose
 * label then reads `No, and tell Antigravity CLI what to do differently`: no
 * rule here matches that one, so no digit is typed into a field a person has
 * open. The titles for a URL and a tool are its changelog's; a dialog whose
 * options read any other way stays the terminal's.
 */
const ANTIGRAVITY: PermissionPromptSpec = {
  titles: [/^Run this command\?$/, /^Allow (?:access to this (?:file|URL)|calling this tool)\?$/],
  choices: [
    { kind: 'once', label: /^Yes, (?:run command|allow access|allow once)$/ },
    { kind: 'always', label: /^Yes, and always allow\b/ },
    { kind: 'mode', label: /^No, and always deny\b/ },
    { kind: 'deny', label: /^No, (?:cancel|deny access)$/ },
  ],
  amend: { hint: /\btab Amend\b/, key: TAB },
  pastesNote: true,
  detailAt: 'above',
  noise: /^Requesting permission for:$/,
  hidden: /^⋯ \((\d+) lines? hidden\)$/u,
  headOverRule: true,
  flushLabels: true,
};

/**
 * OpenCode 1.19.6, watched in tmux (a command, an edit, a folder outside the
 * project, a subagent's command). Its options are one row, `Allow once`,
 * `Allow always`, `Reject`, the cursor told only by its colour; the arrows go
 * round it and Enter takes the one under it. Escape refuses from anywhere.
 *
 * It is 15 rows at most, on any screen, and says nothing of the lines of a
 * command it leaves out.
 *
 * Two choices open a dialog of their own. `Allow always` asks to confirm the
 * patterns it would allow until OpenCode is restarted, where Escape goes back.
 * Refusing a subagent's call opens a field, "Tell OpenCode what to do
 * differently", where Enter refuses, with the words or without; refusing the
 * session's own call ends the turn at once. So the console answers each as it
 * is drawn, and never types a key for a dialog that may not come.
 */
const OPENCODE: PermissionPromptSpec = {
  titles: [/^△ Permission required$/, /^△ Always allow$/],
  choices: [
    { kind: 'once', label: /^Allow once$/ },
    { kind: 'always', label: /^(?:Allow always|Confirm)$/ },
    { kind: 'deny', label: /^Reject$/, key: ESCAPE },
    { kind: 'back', label: /^Cancel$/, key: ESCAPE },
  ],
  amend: null,
  detailAt: 'below',
  across: { hint: /⇆ select/, beside: /• OpenCode \d/, rows: 15 },
  steps: [/^△ Always allow$/, /^△ Reject permission$/],
  pastesNote: true,
  noteStep: {
    title: /^△ Reject permission$/,
    hint: /^enter confirm\s+esc cancel$/,
    send: ENTER,
    back: ESCAPE,
  },
  startsOnly: true,
};

/**
 * Qwen Code 0.35.0, watched in tmux (a command, two at once, a new file). A
 * numbered list where a digit answers at once: `1. Yes, allow once`, then for a
 * command `2. Always allow run 'rm *' commands in this project` and the same
 * for this user, for a file `2. Yes, allow always`, and `No, suggest changes
 * (esc)`, which ends the turn. A narrow screen cuts a label at its end. It
 * hides what does not fit, the last lines of a command and the first of a
 * file, and counts them as rows of the screen. In its auto mode it offers to
 * leave the mode too, which stays the terminal's.
 */
const QWEN: PermissionPromptSpec = {
  titles: [/^Apply this change\?$/, /^Do you want to proceed\?$/, /^Allow execution of\b.*[?…]$/u],
  choices: [
    { kind: 'once', label: /^Yes, allow once$/ },
    { kind: 'always', label: /^(?:Yes, allow always|Always allow)\b/ },
    { kind: 'mode', label: /^Switch to Default Mode\b/ },
    { kind: 'deny', label: /^No, suggest changes\b/ },
  ],
  amend: null,
  detailAt: 'above',
  noise: /^⚠ Contains command substitution\b/u,
  leftOut: /^\.\.\. last \d+ lines? hidden \.\.\.$/,
  opens: { first: /^\s{0,2}\?\s+(?=\S)/, last: /\s*←$/u, wrapped: /^ {4}\S/ },
  startsOnly: true,
};

/**
 * Grok 1.0.122, watched in tmux (commands, two at once, an edit, a new file).
 * Under a bar: what the call is for, its command, then radio buttons with the
 * digit that answers at once before each, the first of them 2: `2 (●) Yes,
 * proceed`, `3 (○) No, reject (type to add feedback)`, `4 (○) Never allow: rm
 * -rf`; for a file `2 (○) Yes, allow edits in <folder>/ and memory for this
 * session`, `3 (●) Yes`, `4 (○) No, reject …`. Refusing ends the turn. The one
 * that stops asking for anything has no digit, and is left to the terminal
 * with the one that never allows. Its feedback can only be typed with the
 * cursor on the refusal, so a note goes as the next message.
 */
const GROK: PermissionPromptSpec = {
  titles: [],
  choices: [
    { kind: 'once', label: /^Yes(?:, proceed)?$/ },
    { kind: 'mode', label: /^Yes, and don['’]t ask again for anything\b/ },
    { kind: 'always', label: /^(?:Yes, allow edits|Always allow)\b/ },
    { kind: 'mode', label: /^Never allow\b/ },
    { kind: 'deny', label: /^No, reject\b/ },
  ],
  amend: null,
  detailAt: 'below',
  radio: { keys: /^\d(?:\/\d)?:select\b/ },
};

/**
 * ZCode 4.0.0 (CLI 0.18.0), read off its TUI's source (`app-approval.ts`,
 * `app-approval-panel.tsx`) and watched in tmux (a command, a new file, an
 * edit). A box with the tool in its top edge: why, the command or the call's
 * input as JSON, cut at 120 cells, what "always" would allow, then the options,
 * with no numbers and the cursor on Deny as it opens. The arrows stop at the
 * first and the last. Refusing one call lets the turn go on.
 */
const ZCODE: PermissionPromptSpec = {
  titles: [/^Approval required: \S/],
  choices: [
    { kind: 'once', label: /^Allow once$/ },
    { kind: 'always', label: /^Always allow(?: Computer Use)? in this project$/ },
    { kind: 'decline', label: /^Deny$/, key: ESCAPE },
  ],
  amend: null,
  detailAt: 'below',
  noise: /^(?:Tool has side effects and|\S+(?: \S+)?) requires approval$/,
  startsOnly: true,
  box: {
    stacked: true,
    foot: /^Up\/Down choose, Enter confirms\b/,
    more: /\.\.\.$/,
    cutAt: 118, // Of 120, where a wide character may not fit.
    scope: /^(?:Exact command only|Command prefix): /,
  },
};

/**
 * Hermes 1.1.0, watched in tmux (a command its patterns flag). A box headed
 * "Dangerous Command" with the command, options where a digit answers at once,
 * and why it asks under them. Refusing one call lets the turn go on. Its cards
 * for a scheduled job have another heading, and stay the terminal's.
 */
const HERMES: PermissionPromptSpec = {
  // One cell may still hold what was there before: tmux gives the sign one, the browser two.
  titles: [/^⚠\uFE0F?\S?\s+Dangerous Command$/u],
  choices: [
    { kind: 'once', label: /^Allow once$/ },
    { kind: 'always', label: /^(?:Allow for this session|Add to permanent allowlist)$/ },
    { kind: 'decline', label: /^Deny$/ },
    { kind: 'mode', label: /^Show full command$/ },
  ],
  amend: null,
  detailAt: 'below',
  startsOnly: true,
  box: {
    stacked: false,
    foot: /^\s*↑\/↓ to select, Enter to confirm\b/u,
    more: /(?:…|\.\.\.)\s*\((?:choose Show full command|command truncated\b.*)\)$/u,
  },
};

const PERMISSION_PROMPTS: Partial<Record<CodingAgentId, PermissionPromptSpec>> = {
  'claude-code': CLAUDE_CODE,
  codex: CODEX,
  antigravity: ANTIGRAVITY,
  opencode: OPENCODE,
  qwen: QWEN,
  grok: GROK,
  zcode: ZCODE,
  hermes: HERMES,
};

/** How `agent`'s permission dialog reads, or undefined for one the console does not answer. */
export function permissionPromptOf(agent: string): PermissionPromptSpec | undefined {
  return Object.hasOwn(PERMISSION_PROMPTS, agent)
    ? PERMISSION_PROMPTS[agent as CodingAgentId]
    : undefined;
}

/** What one option of a dialog on screen is: its label, what it does, its number and its key. */
export interface PermissionOption {
  label: string;
  kind: PermissionChoiceKind | null;
  /** Its place in the dialog, from 0, in screen order. */
  index: number;
  /** The key bound to it, or none to pick it by its number, or by the arrows in a row or a list with no numbers. */
  key: string | null;
}

/** What the keys depend on: the options, where the cursor is, and whether a note opens in place. */
export interface KeyedPermission {
  options: readonly PermissionOption[];
  /** The option under the cursor, from 0. */
  cursor: number;
  /**
   * The key that opens a note on the option under the cursor, `''` when its
   * field is already open; none when the dialog takes none.
   */
  amendKey: string | null;
  /** Its options are one row, picked with the arrows and Enter. */
  across?: boolean;
  /** Its options are a list with no numbers, picked with the arrows and Enter. */
  stacked?: boolean;
  /** A note goes in as one paste (`PermissionPromptSpec.pastesNote`). */
  pastesNote?: boolean;
}

/** The gap between the keys of one answer: the dialog redraws after each. A list with no numbers waits for its cursor instead (`pickOption`). */
export const PERMISSION_KEY_GAP_MS = 120;

/**
 * The keys that pick `choice` (an option's index) on a dialog on screen, one
 * write each. A bound key, the option's number, or the arrows to it along a
 * row, or down a list with no numbers, and Enter. With a note and a
 * dialog that takes one in place: the arrows to the option from the cursor,
 * the key that opens its field, the words on one line, Enter. A note the
 * dialog cannot take is the caller's to send as the next message, once the
 * refusal has landed.
 */
export function permissionChoiceKeys(
  dialog: KeyedPermission,
  choice: number,
  note: string | null = null,
): string[] {
  const option = dialog.options.find((candidate) => candidate.index === choice);
  if (!option) return [];
  const words = note?.replace(/\s*\n\s*/g, ' ').trim() || null;
  const steps = choice - dialog.cursor;
  const arrows = (forward: string, back: string) =>
    Array<string>(Math.abs(steps)).fill(steps > 0 ? forward : back);
  if (words && dialog.amendKey !== null) {
    const open = dialog.amendKey === '' ? [] : [dialog.amendKey];
    return [...arrows(DOWN, UP), ...open, dialog.pastesNote ? pasted(words) : words, ENTER];
  }
  if (option.key) return [option.key];
  if (dialog.across) return [...arrows(RIGHT, LEFT), ENTER];
  return dialog.stacked ? [...arrows(DOWN, UP), ENTER] : [String(option.index + 1)];
}
