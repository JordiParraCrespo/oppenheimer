import type {
  KeyedPermission,
  PermissionOption,
  PermissionPromptSpec,
} from '@oppenheimer/shared/sessions';
import { readPermissionBox } from './permission-box';
import { askedCall } from './permission-call';
import { readPermissionRadio } from './permission-radio';
import { readPermissionRow, type ScreenShade } from './permission-row';
import { DIALOG_ROWS } from './screen-rows';
import type { ChatToolCall, ChatTurn } from './session-chat-types';

/**
 * The permission dialog the agent draws before a tool runs, as the terminal
 * shows it: its question, what it says it asks about, and its options with
 * the keys that pick them (`permissionChoiceKeys`). The transcript holds only
 * the call; whether the agent waits on the person, and what it offers them,
 * only the screen says, so the chat reads it there.
 */
export interface ChatPermissionPrompt extends KeyedPermission {
  /** The dialog's words and options, joined: stable while it is on screen, another for the next. */
  id: string;
  /** Its question ("Do you want to proceed?"). */
  title: string;
  /** Its first line, what kind of thing it asks ("Bash command", "Edit file"). */
  head: string | null;
  /** The lines between that and the question: the command, the file, the URL. */
  detail: string[];
  /**
   * Which lines of what it asks may be missing from `detail`: the first, of a
   * dialog taller than the screen, or the last, of one the agent draws no
   * taller than this. Null when it is all there.
   */
  cut?: 'top' | 'bottom' | null;
  /** The line of `detail` that stands for others the agent left out, and how many (`PermissionPromptSpec.hidden`). */
  hidden?: { at: number; lines: number } | null;
  /** It may draw only the start of a long command (`PermissionPromptSpec.startsOnly`). */
  startsOnly?: boolean;
  options: PermissionOption[];
  /** A choice in the dialog before opened it, so it asks about that choice and not about the call. */
  step?: boolean;
}

/** How many lines under its question may be what it asks about. */
const DETAIL_ROWS = 12;
/** How many rows its question may take, wrapped on a narrow screen. */
const TITLE_ROWS = 3;
/** How many rows under its last option its footer may be. */
const FOOTER_ROWS = 3;

/** A numbered option, the cursor before it or not: `❯ 1. Yes`, `  2. No`. */
const OPTION = /^(\s*)([❯›>▶➤])?(\s*)([1-9])[.)]\s+(\S.*)$/u;
/** A rule across the screen: the line Claude Code draws over a dialog, or a box's edge. */
const RULE = /^[\s─━═╭╮╰╯┌┐└┘]{8,}$/u;
/** A dotted rule round a dialog's command or diff, which bounds nothing. */
const DOTTED = /^[\s╌┄┈]{8,}$/u;
/**
 * The rule over a dialog, from the screen's edge: what a command draws is
 * indented under it, a banner or a diagram of its own included.
 */
const DIALOG_TOP = /^[╭┌]?[─━═]{8,}[╮┐]?$/u;
/** A box's sides, taken off a line before it is read. */
const SIDES = /^[\s│┃]+|[\s│┃]+$/gu;
/** What an option's label ends with to name its key, which the card says in its own way. */
const KEY_HINT = /\s*\((?:esc|shift\+tab|[a-z])\)$/iu;

interface OptionRow {
  n: number;
  label: string;
  cursor: boolean;
  /** Where the label starts, for the rows a long one wrapped onto. */
  column: number;
}

function optionRow(row: string): OptionRow | null {
  const match = OPTION.exec(row.replace(/[\s│┃]+$/u, ''));
  if (!match) return null;
  const [, lead = '', cursor, gap = '', n = '0', label = ''] = match;
  return {
    n: Number(n),
    label: label.trim(),
    cursor: cursor !== undefined,
    column: lead.length + (cursor ? cursor.length : 0) + gap.length + 3,
  };
}

const clean = (row: string) => row.replace(SIDES, '');

/**
 * The question over the options, which start at `first`: the line right over
 * them, or, where the dialog says what it asks about under it, the first line
 * over that which reads as one. On a narrow screen it goes on for a row or
 * two more, so each place is read with the rows under it joined.
 */
function titleOver(
  spec: PermissionPromptSpec,
  rows: readonly string[],
  first: number,
): { title: string; at: number; end: number } | null {
  let passed = 0;
  for (let at = first - 1; at >= 0 && first - at <= DETAIL_ROWS + TITLE_ROWS; at--) {
    if (RULE.test(rows[at] ?? '')) return null;
    if (clean(rows[at] ?? '') === '') continue;
    let title = '';
    for (let end = at; end < Math.min(first, at + TITLE_ROWS); end++) {
      const line = clean(rows[end] ?? '');
      if (line === '') break;
      title = title ? `${title} ${line}` : line;
      if (spec.titles.some((pattern) => pattern.test(title))) return { title, at, end };
    }
    passed += 1;
    if (spec.detailAt === 'above' && passed >= TITLE_ROWS) return null;
  }
  return null;
}

/**
 * The permission dialog at the bottom of a screen, read with the agent's
 * spec (`permissionPromptOf`), given as its rows top to bottom; none when
 * none is drawn. The dialog is its question, then options numbered from 1 in
 * order, a label that wrapped indented under its start; over the question,
 * up to the rule over the dialog, what it asks about. A question the agent's
 * spec does not know, an option it cannot tell, or a dialog with no way to
 * allow or to refuse is no dialog: the console never answers what it cannot
 * read. Only the lowest one counts, so one left in the scrollback is not.
 * `shade` is the colour behind each character, the one thing that shows the
 * cursor of an agent whose options are a row (`permission-row.ts`). That row,
 * Grok's radio buttons (`permission-radio.ts`) and a dialog in a box
 * (`permission-box.ts`) are read apart; where the spec says
 * how a dialog opens (`opens`), that row ends it and not a rule.
 */
export function readPermissionPrompt(
  spec: PermissionPromptSpec,
  screen: readonly string[],
  shade: ScreenShade = () => undefined,
): ChatPermissionPrompt | null {
  if (spec.across) return readPermissionRow({ ...spec, across: spec.across }, screen, shade);
  if (spec.radio) return readPermissionRadio({ ...spec, radio: spec.radio }, screen);
  if (spec.box) return readPermissionBox({ ...spec, box: spec.box }, screen);
  const rows = screen.slice(-DIALOG_ROWS).map((row) => row.trimEnd());
  let first = -1;
  for (let at = rows.length - 1; at >= 0; at--) {
    if (optionRow(rows[at] ?? '')?.n === 1) {
      first = at;
      break;
    }
  }
  if (first < 0) return null;

  const found: OptionRow[] = [];
  let end = first;
  for (let at = first; at < rows.length; at++) {
    const raw = rows[at] ?? '';
    const option = optionRow(raw);
    if (option?.n === found.length + 1) {
      found.push(option);
      end = at;
      continue;
    }
    const last = found.at(-1);
    const indent = raw.length - raw.trimStart().length;
    if (option || !last || raw.trim() === '' || (indent < last.column && !spec.flushLabels)) break;
    last.label = `${last.label} ${raw.trim()}`;
    end = at;
  }
  if (found.length < 2) return null;

  const titled = titleOver(spec, rows, first);
  if (!titled) return null;
  const { title, at: titleAt, end: titleEnd } = titled;

  const options: PermissionOption[] = [];
  const labels = found.map((row) => row.label.replace(KEY_HINT, '').trim());
  for (const [index, label] of labels.entries()) {
    const rule = spec.choices.find((choice) => choice.label.test(label));
    if (!rule) return null;
    // Cut to the same words on a narrow screen, two rows cannot be told apart
    // (Qwen Code's "in this project" and "for this user"): the terminal's to answer.
    const twin = labels.indexOf(label) !== labels.lastIndexOf(label);
    options.push({ label, kind: twin ? 'mode' : rule.kind, index, key: rule.key ?? null });
  }
  const allows = options.some((option) => option.kind === 'once');
  const refuses = options.some((option) => option.kind === 'deny' || option.kind === 'decline');
  if (!allows || !refuses) return null;

  const said: string[] = [];
  let over: string | null = null;
  let cut: 'top' | 'bottom' | null = spec.detailAt === 'above' ? 'top' : null;
  if (spec.detailAt === 'below') {
    for (const raw of rows.slice(titleEnd + 1, first)) said.push(clean(raw));
  } else {
    for (let at = titleAt - 1; at >= 0; at--) {
      const raw = rows[at] ?? '';
      const above = rows[at - 1] ?? '';
      const opening = spec.opens ? openingOver(spec.opens, rows, at) : null;
      if (opening !== null) {
        over = opening || null;
        cut = null;
        break;
      }
      // A banner too long for its row goes on at the edge too, but not under a head.
      if (DIALOG_TOP.test(raw) && (!spec.headOverRule || /^\p{L}/u.test(above))) {
        over = clean(above) || null;
        cut = null;
        break;
      }
      if (!DOTTED.test(raw)) said.unshift(clean(raw));
    }
  }
  const lines = said.filter(
    (line) => line !== '' && !spec.noise?.test(line) && !spec.leftOut?.test(line),
  );
  if (cut === null && said.some((line) => spec.leftOut?.test(line))) cut = 'bottom';
  const footer = rows
    .slice(end + 1, end + 1 + FOOTER_ROWS)
    .map(clean)
    .join(' ');
  const amendKey = spec.amend?.hint.test(footer) ? spec.amend.key : null;
  const cursor = Math.max(
    0,
    found.findIndex((row) => row.cursor),
  );
  const named = spec.headOverRule === true || spec.opens !== undefined;
  const headed = spec.detailAt === 'above' && !named && !cut;
  const overRule = named ? over : null;
  const head = headed ? (lines[0] ?? null) : overRule;
  const detail = headed ? lines.slice(1) : lines;
  // Not what the card leaves to the terminal: Antigravity adds two such
  // options while its cursor is on No, and it is the same dialog.
  const offered = options.filter((option) => option.kind !== 'mode');
  return {
    // The heading too: the same change to another file differs in nothing else.
    id: [title, head ?? '', ...lines, ...offered.map((option) => option.label)].join('\u0000'),
    title,
    head,
    detail,
    cut,
    hidden: hiddenIn(spec, detail),
    options,
    cursor,
    amendKey,
    pastesNote: spec.pastesNote === true,
    startsOnly: spec.startsOnly === true,
  };
}

/**
 * What a dialog opens on, its lowest row at `at`: null when that row is not
 * part of it, and `''` when it starts over the top of the screen. A blank row
 * is under it, which tells its wrapped rows from the dialog's own words: a new
 * file's first nine lines are as far in once it has ten, for their numbers.
 */
function openingOver(
  { first, last, wrapped }: NonNullable<PermissionPromptSpec['opens']>,
  rows: readonly string[],
  at: number,
): string | null {
  let top = at;
  while (top > 0 && wrapped.test(rows[top] ?? '')) top--;
  const row = rows[top] ?? '';
  if (!first.test(row)) {
    const offScreen = top === 0 && wrapped.test(row) && (rows[at + 1] ?? '').trim() === '';
    return offScreen ? '' : null;
  }
  const under = rows.slice(top + 1, at + 1).map((more) => more.trim());
  return [row.replace(first, '').replace(last, ''), ...under].join(' ');
}

/** The line that says how many of a command's lines are not drawn, where the agent has one. */
function hiddenIn(spec: PermissionPromptSpec, detail: readonly string[]) {
  const matches = detail.map((line) => spec.hidden?.exec(line) ?? null);
  const at = matches.findIndex(Boolean);
  return at < 0 ? null : { at, lines: Number(matches[at]?.[1]) };
}

/** Whether two readings say the same, so an unchanged screen publishes nothing. */
export function samePermissionPrompt(
  a: ChatPermissionPrompt | null,
  b: ChatPermissionPrompt | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.cursor === b.cursor && a.amendKey === b.amendKey;
}

/** A permission the agent waits on: the dialog on screen, and the call it asks about. */
export interface ChatPendingPermission {
  prompt: ChatPermissionPrompt;
  /**
   * The call the dialog asks about (`askedCall`); none while the transcript
   * has not caught up with the screen, for a dialog that asks about the
   * choice before it (`ChatPermissionPrompt.step`), and where the dialog's
   * words are no open call's: the card then shows the words.
   */
  call: ChatToolCall | null;
}

/** The calls with no result among `steps`, each followed into a subagent still at work. */
function openCalls(steps: ChatTurn['steps']): ChatToolCall[] {
  return steps.flatMap((step) => {
    if (step.kind !== 'tool' || step.call.status !== 'running') return [];
    const inner = step.call.subagent ? openCalls(step.call.subagent.steps) : [];
    if (inner.length > 0) return inner;
    return step.call.kind === 'question' ? [] : [step.call];
  });
}

/**
 * Whether the agent waits on the person's permission, and for what: the
 * dialog on its screen (`readPermissionPrompt`), with the call of the turn it
 * asks about. A dialog on screen comes before a question the agent asked in
 * the same breath (`AskUserQuestion`), whose picker it draws after. None when
 * no dialog is drawn: the turn goes on, or the agent's dialog is not one the
 * console reads; a question's picker never reads as one.
 */
export function pendingPermission(
  turn: ChatTurn | undefined,
  prompt: ChatPermissionPrompt | null,
): ChatPendingPermission | null {
  if (!prompt) return null;
  const calls = turn && !prompt.step ? openCalls(turn.steps) : [];
  return { prompt, call: askedCall(prompt, calls) };
}

/** One command of a line, between the operators that join several. */
const SEGMENTS = /\s*(?:&&|\|\||[;|&\n])\s*/;
/**
 * What makes a command worth a second look before it is allowed: it deletes
 * a tree, rewrites what others share, or hands the machine to something
 * else. Each pattern reads one command of the line, so a flag after the
 * subcommand or a `-C dir` before it still counts.
 */
const RISKY: readonly RegExp[] = [
  // rm -rf, rm -fr, rm -r -f, rm --recursive --force
  /^(?:sudo\s+)?rm\b(?=.*\s(?:-[a-zA-Z]*[rR]|--recursive\b))(?=.*\s(?:-[a-zA-Z]*f|--force\b))/,
  /^(?:sudo\s+)?git\s.*\bpush\b.*(?:\s(?:-f|--force(?:-with-lease)?)\b|\s\+\S)/,
  /^(?:sudo\s+)?git\s.*\breset\b.*--hard\b/,
  /^(?:sudo\s+)?git\s.*\bclean\b.*\s-[a-zA-Z]*f/,
  /^(?:sudo\s+)?git\s.*\bbranch\b.*\s-D\b/,
  /^sudo\b/,
  /^(?:mkfs|fdisk|dd)\b/,
  /^chmod\s.*-R\b.*\b777\b/,
  /\bdrop\s+(?:table|database)\b/i,
];

/**
 * Whether a command the agent wants to run deserves a warning tint on the
 * card. A hint, never a gate: it fails towards saying nothing, and a command
 * it misses is still the person's to read.
 */
export function riskyCommand(command: string): boolean {
  const segments = command.trim().split(SEGMENTS);
  return segments.some((segment, index) => {
    // A download is only worth a word when it is piped into a shell.
    if (/^(?:curl|wget)\b/.test(segment)) {
      return /^(?:sudo\s+)?(?:ba|z)?sh\b/.test(segments[index + 1] ?? '');
    }
    return RISKY.some((pattern) => pattern.test(segment));
  });
}
