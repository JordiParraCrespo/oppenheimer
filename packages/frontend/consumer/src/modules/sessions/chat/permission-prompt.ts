import type {
  KeyedPermission,
  PermissionOption,
  PermissionPromptSpec,
} from '@oppenheimer/shared/sessions';
import { readPermissionRow, type ScreenShade } from './permission-row';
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
  options: PermissionOption[];
  /** A choice in the dialog before opened it, so it asks about that choice and not about the call. */
  step?: boolean;
}

/** How much of the bottom of the screen a dialog is looked for in. */
const DIALOG_ROWS = 40;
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
 * cursor of an agent whose options are a row (`permission-row.ts`).
 */
export function readPermissionPrompt(
  spec: PermissionPromptSpec,
  screen: readonly string[],
  shade: ScreenShade = () => undefined,
): ChatPermissionPrompt | null {
  if (spec.across) return readPermissionRow({ ...spec, across: spec.across }, screen, shade);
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
  for (const [index, row] of found.entries()) {
    const label = row.label.replace(KEY_HINT, '').trim();
    const rule = spec.choices.find((choice) => choice.label.test(label));
    if (!rule) return null;
    options.push({ label, kind: rule.kind, index, key: rule.key ?? null });
  }
  const allows = options.some((option) => option.kind === 'once');
  const refuses = options.some((option) => option.kind === 'deny' || option.kind === 'decline');
  if (!allows || !refuses) return null;

  const said: string[] = [];
  let over: string | null = null;
  let cut: 'top' | null = spec.detailAt === 'above' ? 'top' : null;
  if (spec.detailAt === 'below') {
    for (const raw of rows.slice(titleEnd + 1, first)) said.push(clean(raw));
  } else {
    for (let at = titleAt - 1; at >= 0; at--) {
      const raw = rows[at] ?? '';
      const above = rows[at - 1] ?? '';
      // A banner too long for its row goes on at the edge too, but not under a head.
      if (DIALOG_TOP.test(raw) && (!spec.headOverRule || /^\p{L}/u.test(above))) {
        over = clean(above) || null;
        cut = null;
        break;
      }
      if (!DOTTED.test(raw)) said.unshift(clean(raw));
    }
  }
  const lines = said.filter((line) => line !== '' && !spec.noise?.test(line));
  const footer = rows
    .slice(end + 1, end + 1 + FOOTER_ROWS)
    .map(clean)
    .join(' ');
  const amendKey = spec.amend?.hint.test(footer) ? spec.amend.key : null;
  const cursor = Math.max(
    0,
    found.findIndex((row) => row.cursor),
  );
  const headed = spec.detailAt === 'above' && !spec.headOverRule && !cut;
  const overRule = spec.headOverRule ? over : null;
  const head = headed ? (lines[0] ?? null) : overRule;
  const detail = headed ? lines.slice(1) : lines;
  // Not what the card leaves to the terminal: Antigravity adds two such
  // options while its cursor is on No, and it is the same dialog.
  const offered = options.filter((option) => option.kind !== 'mode');
  return {
    id: [title, ...lines, ...offered.map((option) => option.label)].join('\u0000'),
    title,
    head,
    detail,
    cut,
    options,
    cursor,
    amendKey,
    pastesNote: spec.pastesNote === true,
  };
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

/** Words without the spaces a dialog wraps and indents them with. */
const bare = (text: string) => text.replace(/\s+/gu, '');

/** What a command's dialog calls it, in its head, its question or its first line. */
const COMMAND = /\bcommand\b/iu;
/** The prompt Codex and OpenCode draw a command after; what is over it says why it runs. */
const PROMPT = /^\$\s/u;

const asksCommand = ({ title, head, detail }: ChatPermissionPrompt) =>
  [title, head ?? '', detail[0]?.startsWith('#') ? detail[0] : ''].some((said) =>
    COMMAND.test(said),
  ) || detail.some((line) => PROMPT.test(line));

/** What a dialog about a file or a page calls it. One about a tool is neither's, whatever its arguments name. */
const FILE = /\b(?:file|files|edits?|write|create|changes)\b/iu;
const LOOK = /\b(?:file|read|(?:web)?fetch|url|web|search|access)\b/iu;
const TOOL = /\btools?\b/iu;

/** Whether the dialog, by what it calls itself, can be about a call of this kind. */
function canBeAbout(prompt: ChatPermissionPrompt, { kind }: ChatToolCall): boolean {
  if (asksCommand(prompt)) return kind === 'command';
  const said = `${prompt.title} ${prompt.head ?? prompt.detail[0] ?? ''}`;
  if (TOOL.test(said)) return false;
  if (kind === 'edit' || kind === 'write') return FILE.test(said);
  return (kind === 'read' || kind === 'web' || kind === 'search') && LOOK.test(said);
}

/** What Antigravity puts for the rest of a command too long to draw. */
const HIDDEN = /^⋯ \((\d+) lines? hidden\)$/u;

/** Whether a dialog that hides lines of its command shows this one's others, and hides as many as it has. */
function hidesRestOf({ detail }: ChatPermissionPrompt, command: string): boolean {
  const at = detail.findIndex((line) => HIDDEN.test(line));
  if (at < 0) return false;
  const lines = command.split('\n').filter((line) => line.trim() !== '');
  const after = detail.length - at - 1;
  const shown = [...lines.slice(0, at), ...(after > 0 ? lines.slice(-after) : [])];
  const said = detail.filter((_, index) => index !== at);
  return (
    lines.length === said.length + Number(HIDDEN.exec(detail[at] ?? '')?.[1]) &&
    shown.every((line, index) => bare(line) === bare(said[index] ?? ''))
  );
}

/** The command a dialog asks about, spaces aside: all it says but why it runs. */
function commandOf({ detail }: ChatPermissionPrompt, description: string | null): string {
  const from = detail.findIndex((line) => PROMPT.test(line));
  if (from >= 0) return bare(detail.slice(from).join(' ').replace(PROMPT, ''));
  const said = bare(detail.join(' '));
  const why = bare(description ?? '');
  return why !== '' && said.startsWith(why) ? said.slice(why.length) : said;
}

/** Whether the dialog says it is about this file, by its path or its name, before what it would put there. */
function namesFile({ title, head, detail }: ChatPermissionPrompt, path: string): boolean {
  const said = [title, head ?? '', detail[0] ?? ''];
  if (said.some((line) => bare(line).includes(bare(path)))) return true;
  const name = path.split('/').at(-1) ?? '';
  return said.some((line) =>
    line.split(/[\s/"'`()]+/u).some((word) => word === name || word === `${name}?`),
  );
}

/** Whether the dialog's words are this call's, and all of it: a part of a command is another command. */
function asksAbout(prompt: ChatPermissionPrompt, call: ChatToolCall): boolean {
  const { kind, target } = call;
  if (!target) return false;
  if (kind === 'command') {
    return commandOf(prompt, call.description) === bare(target) || hidesRestOf(prompt, target);
  }
  if (kind === 'edit' || kind === 'write') return namesFile(prompt, target);
  return bare([prompt.title, prompt.head ?? '', ...prompt.detail].join(' ')).includes(bare(target));
}

/** Whether the dialog draws the start of this command, and stops. */
function goesOn(
  prompt: ChatPermissionPrompt,
  { kind, target, description }: ChatToolCall,
): boolean {
  const said = commandOf(prompt, description);
  const command = bare(target ?? '');
  return (
    kind === 'command' &&
    prompt.across === true &&
    said !== '' &&
    command !== said &&
    command.startsWith(said)
  );
}

/**
 * Which open call the dialog asks about, by its own words: an agent that
 * makes several calls at once asks about them one after another, in any
 * order, with every one of them open. Two it could be are none, unless they
 * are the same command. A lone call is it too where the dialog says nothing of
 * its own, or shows only part of the command.
 */
function askedCall(prompt: ChatPermissionPrompt, open: ChatToolCall[]): ChatToolCall | null {
  const [only] = open;
  if (!only) return null;
  if (prompt.cut === 'top') {
    if (only.kind !== 'command' || open.length > 1) return null;
    const target = bare(only.target ?? '');
    return prompt.detail.every((line) => target.includes(bare(line))) ? only : null;
  }
  const calls = open.filter((call) => canBeAbout(prompt, call));
  if (prompt.detail.length === 0) return open.length === 1 ? (calls[0] ?? null) : null;
  const named = calls.filter((call) => asksAbout(prompt, call) || goesOn(prompt, call));
  const [first] = named;
  if (!first) return null;
  const same = named.every((call) => call.kind === 'command' && call.target === first.target);
  return named.length === 1 || same ? first : null;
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
