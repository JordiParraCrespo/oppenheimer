import { permissionPromptOf } from '@oppenheimer/shared/sessions';
import { cutColumn } from './screen-column';
import { lowestRow } from './screen-rows';

/**
 * What the agent says it is doing while a turn runs, read off its spinner
 * line: Claude Code's word for the moment ("Mustering", "Moonwalking", a
 * task's own "Running the tests") and what it counts beside it ("4m 31s ·
 * ↓ 15.9k tokens · thinking with medium effort"), Codex's title of its last
 * thought, Antigravity's "Running command". The transcript never
 * records it; only the screen has it, so the terminal reads it there and
 * hands it to the chat.
 */
export interface ChatActivity {
  /** None where the agent shows no words of its own (OpenCode, ZCode, and Qwen Code between its phrases), or only names the call the chat draws already (Hermes). */
  verb: string | null;
  /** The counts after the word, without the "esc to interrupt" hint; none when it shows none. */
  detail: string | null;
  /**
   * What the command in flight last printed, as the agent shows it under
   * the call while it runs (`readCommandTail`, `readOpenCode`, `readQwen`); absent while no command
   * runs, or when the screen shows none of its output.
   */
  tail?: ChatCommandTail;
}

/**
 * The last lines a running command printed, read off the screen: the
 * transcript has none of its output until the result lands.
 */
export interface ChatCommandTail {
  /** The command as the call's header shows it, cut where the agent cut it; none when it could not be read. */
  command: string | null;
  /** Its last lines, oldest first, as wide as the screen drew them; empty before it printed anything. */
  lines: string[];
}

/**
 * The spinner line: one of the glyphs Claude Code cycles through, its word
 * ending in an ellipsis, then the counts in brackets, which open with a
 * duration ("12s", "4m 31s") or carry the interrupt hint. The brackets are
 * what tell it from a line of output that happens to start with a star. A
 * line wider than the screen comes cut short or wrapped, so the closing
 * bracket may be missing; what the counts open with still tells it.
 */
const SPINNER = /^\s*[·✢✳✶✻✽*]\s+(\S.{0,119}?)(?:…|\.\.\.)\s+\(([^)]*)(\))?\s*$/u;
const COUNTS = /^\s*(?:\d+[hms]\b|.*\besc to interrupt\b)/i;
/**
 * The two shapes of that line with no brackets (2.1.358): the word alone,
 * until the model has written something or some twenty seconds have gone, and
 * why a request was refused and when it goes again ("529 Overloaded · retrying
 * in 1s · attempt 3/10"), which a narrow screen wraps. A line of output can
 * read like either, so they count only over the footer of an agent at work.
 */
const SPINNER_BARE = /^[·✢✳✶✻✽*]\s+(\S.{0,119}?)(?:…|\.\.\.)\s*$/u;
const SPINNER_RETRY =
  /^[·✢✳✶✻✽*]\s+(\S.{0,299}?)\s+·\s+(retrying in (?:\d+[hms]\s?)+(?:\s*·\s+attempt \d+\/\d+)?)/u;
/** The footer's hint while a turn runs, which a narrow screen cuts at its end. */
const AT_WORK = /\besc to i/;
const HINT = /\s*·?\s*esc to interrupt\s*·?\s*/i;

/**
 * Codex's line (0.180.0): a bullet that blinks, "Working" or the title of its
 * last thought, then how long the turn runs beside the interrupt hint. What
 * follows counts the terminals it runs, the call's own among them, and a
 * narrow screen cuts the line there, or in the hint or the time itself, so it
 * is left to the terminal. "Working" alone is
 * what the turn's own header says, with its clock, so it is not said twice.
 */
const CODEX =
  /^[•◦]\s+(\S.{0,119}?)\s+\((?:(\d+[hms][\dhms ]*?)\s+•(?:\s+esc to interrupt\)|[^()]*…\s*$)|\d[\dhms ]*…\s*$)/u;
/** The line Codex ends a turn on: a spinner line above it is a quote of one. */
const CODEX_DONE = /^\s*[▸▾]?\s*Worked for \d/u;
/** Antigravity's line (1.6.4): a braille spinner, what it does, and after a second how long. */
const ANTIGRAVITY = /^[\u2801-\u28ff]\s+(\S.{0,119}?)\.\.\.(?:\s+(\d+[hms][\dhms ]*))?\s*$/u;
/** Antigravity's footer at rest. */
const ANTIGRAVITY_DONE = /^\? for shortcuts/;

/** The lowest row that is the agent's spinner line, unless a row under it says the turn is over. */
function spinnerLine(rows: readonly string[], line: RegExp, done: RegExp): ChatActivity | null {
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index] ?? '';
    if (done.test(row)) return null;
    const match = line.exec(row);
    if (match) return { verb: (match[1] ?? '').trim(), detail: match[2]?.trim() ?? null };
  }
  return null;
}

function codexActivity(activity: ChatActivity | null): ChatActivity | null {
  return activity?.verb === 'Working' ? null : activity;
}

/**
 * The block OpenCode (1.19.6) draws a shell call in, hung from a bar: while
 * it runs a braille spinner stands where the `$` goes, its command wraps onto
 * the rows under it, and what it printed follows a blank one. Past ten lines the
 * block keeps the first ones and ends on `…` and how to open it.
 */
const BLOCK_ROW = /^\s*┃(?: {2}(.*))?$/u;
const BLOCK_HEADER = /^[\u2801-\u28ff]\s+(\S.*)$/u;
const BLOCK_MORE = /^Click to (?:expand|collapse)\s*$/;
/** The foot of the column it draws beside the conversation past 120 columns. */
const BESIDE = permissionPromptOf('opencode')?.across?.beside;

/**
 * OpenCode's footer while it waits to try a failed request again: the bar that
 * moves, why it failed, then "[retrying in 4s attempt #2]". A narrow screen
 * wraps it with the bar over the words' spaces and the end of each row lost, so
 * only the first row's words are whole.
 */
const RETRY_BAR = /^\s*[⬝■]/u;
const RETRYING = /\[re[a-z]*(?:\s+(?:in\s+)?(~?\d+\s?[a-z]+(?:\s\d+[hms])?))?/u;
const RETRY_ROWS = 6;
const RETRY_CHARS = 120;

function openCodeRetry(rows: readonly string[]): ChatActivity | null {
  let at = rows.length - 1;
  while (at >= 0 && !RETRY_BAR.test(rows[at] ?? '')) at--;
  if (at < 0) return null;
  const footer = rows.slice(at, at + RETRY_ROWS).map((row) => row.replace(/[⬝■]/gu, ' ').trim());
  const match = RETRYING.exec(footer.join(' '));
  const why = (footer[0] ?? '')
    .replace(/\s*\[re.*$/u, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,]$/, '');
  if (!match || why === '') return null;
  const verb = Array.from(why).slice(0, RETRY_CHARS).join('');
  return { verb, detail: match[1] ? `retrying in ${match[1]}` : 'retrying' };
}

/**
 * Why OpenCode waits to try again, or what the shell call in flight printed on
 * its screen; it draws a bar that moves where the others draw words, so a call
 * has no verb.
 */
export function readOpenCode(rows: readonly string[]): ChatActivity | null {
  const screen = BESIDE ? cutColumn(rows, BESIDE) : rows;
  const retry = openCodeRetry(screen);
  if (retry) return retry;
  const block = screen.map((row) => BLOCK_ROW.exec(row.trimEnd()));
  for (let index = rows.length - 1; index >= 0; index--) {
    const header = BLOCK_HEADER.exec(block[index]?.[1] ?? '');
    if (!header) continue;
    let command = header[1] ?? '';
    let at = index + 1;
    for (; block[at]?.[1]?.trim(); at++) command += ` ${block[at]?.[1]?.trim()}`;
    const lines: string[] = [];
    for (; block[at]; at++) {
      const text = block[at]?.[1] ?? '';
      if (BLOCK_MORE.test(text)) break;
      if (text.trim() !== '') lines.push(text);
    }
    return { verb: null, detail: null, tail: { command: command.trim(), lines: clip(lines) } };
  }
  return null;
}

export function readCodex(rows: readonly string[]): ChatActivity | null {
  return codexActivity(spinnerLine(rows, CODEX, CODEX_DONE));
}

export function readAntigravity(rows: readonly string[]): ChatActivity | null {
  return spinnerLine(rows, ANTIGRAVITY, ANTIGRAVITY_DONE);
}

/**
 * Claude Code leaves its last spinner frame on screen when it stops to ask
 * (a permission, an edit, a numbered Yes / No). The same phrases the runner's
 * manifest reads as `blocked` (`agents/claude/screen.json`, `question`) say the
 * line above them is not work in progress.
 */
const ASKING = [
  /\bdo you want to (?:proceed|continue|allow|make|create)\b/i,
  /\b(?:waiting for (?:your )?(?:permission|input|approval|confirmation)|(?:permission|approval) (?:needed|required))\b/i,
  /\bpress enter to (?:continue|confirm)\b/i,
  /[([]\s*y\/n\s*[)\]]/i,
  /^\s*(?:[❯›>▶➤]\s*)?\d\.\s+(?:yes|no)\b/i,
];

/** How many rows a spinner line wrapped onto past its first: its counts never run longer. */
const WRAPPED_ROWS = 2;

/**
 * Claude Code's spinner line on a screen, given as its rows top to bottom; none when
 * the agent is not working, or when it stopped under the spinner to ask
 * something. The whole screen is read, since a todo list or a
 * long draft can stand between the spinner and the foot. The lowest match
 * wins, since an earlier frame's line can survive above the live one. A line
 * whose bracket is still open takes the rows under it when they close it,
 * the way a narrow screen wrapped it. A shell call running above the
 * spinner brings what it last printed (`tail`).
 */
export function readClaude(rows: readonly string[]): ChatActivity | null {
  for (let index = rows.length - 1; index >= 0; index--) {
    let line = rows[index] ?? '';
    let match = SPINNER.exec(line);
    // The rows under an open bracket are its tail only if they close it;
    // otherwise they are what Claude Code drew under a line it cut short.
    for (let next = 1; match && !match[3] && next <= WRAPPED_ROWS; next++) {
      const row = rows[index + next]?.trim();
      if (!row) break;
      line = `${line.trimEnd()} ${row}`;
      const joined = SPINNER.exec(line);
      if (joined?.[3]) match = joined;
    }
    if (!match) {
      const plain = readPlainSpinner(rows, index);
      if (plain) return plain;
      continue;
    }
    const [, verb = '', counts = ''] = match;
    if (!COUNTS.test(counts)) continue;
    if (rows.slice(index + 1).some((row) => ASKING.some((asking) => asking.test(row)))) return null;
    const detail = counts.replace(HINT, ' · ').replace(/^[\s·]+|[\s·]+$/g, '');
    const activity: ChatActivity = { verb: verb.trim(), detail: detail === '' ? null : detail };
    const tail = readCommandTail(rows.slice(0, index));
    return tail ? { ...activity, tail } : activity;
  }
  return null;
}

/** A spinner line with no brackets (`SPINNER_BARE`, `SPINNER_RETRY`), with the rows a retry wrapped onto. */
function readPlainSpinner(rows: readonly string[], index: number): ChatActivity | null {
  const row = rows[index] ?? '';
  const bare = SPINNER_BARE.exec(row);
  const wrapped = rows
    .slice(index, index + 1 + WRAPPED_ROWS)
    .map((part) => part.trim())
    .join(' ');
  const retry = bare ? null : SPINNER_RETRY.exec(wrapped);
  if (!bare && !retry) return null;
  if (!rows.slice(index + 1).some((under) => AT_WORK.test(under))) return null;
  const verb = (bare ?? retry)?.[1] ?? '';
  return { verb: verb.trim().replace(/\.$/, ''), detail: retry?.[2] ?? null };
}

/** A rule over or under Claude Code's input box. */
const BOX_RULE = /^\s*─{8,}/u;
const BOX_PROMPT = /^\s*❯(?:\s|$)/u;

/**
 * Whether Claude Code is back at its prompt: its input box is on the screen,
 * with nothing over it that says it works and no hint under it to interrupt.
 * A dialog takes the box's place, or stands over it until its draft goes, so one
 * that asks is not at rest. A footer cut
 * before its hint leaves a spinner line right over the box to say it works.
 */
export function claudeAtRest(rows: readonly string[]): boolean {
  const box = lowestRow(
    rows,
    (row, index) => BOX_PROMPT.test(row) && BOX_RULE.test(rows[index - 1] ?? ''),
  );
  if (box < 0 || claudeHoldsQuestion(rows) || readClaude(rows) !== null) return false;
  if (rows.some((row) => AT_WORK.test(row))) return false;
  const over = rows.slice(0, box - 1).filter((row) => row.trim() !== '');
  return !over
    .slice(-1 - WRAPPED_ROWS)
    .some((row) => SPINNER_BARE.test(row) || SPINNER_RETRY.test(row));
}

/**
 * What Claude Code says over its box while a question waits for the draft in it
 * to go, and how many rows over it that can start: the row with the model and its
 * effort can stand between, and a narrow screen wraps the second.
 */
const HELD_BACK = [
  { says: /^\s*Send or clear your message to /, rows: 2 },
  { says: /^\s*Claude has a question for you\.(?: It\b|\s*$)/, rows: 4 },
];
/** A rule of the box, which a long draft writes how much of it is hidden on. */
const BOX_EDGE = /^\s*─{3,}/u;

/**
 * Whether Claude Code holds a question back until its prompt is empty, which
 * is what a message does first: the question would open under the words, and
 * their Enter answer it.
 */
export function claudeHoldsQuestion(rows: readonly string[]): boolean {
  const drawn = rows.filter((row) => row.trim() !== '');
  const foot = lowestRow(drawn, (row) => BOX_EDGE.test(row));
  const head = lowestRow(drawn.slice(0, Math.max(0, foot)), (row) => BOX_EDGE.test(row));
  if (head < 0) return false;
  return HELD_BACK.some(({ says, rows: over }) =>
    drawn.slice(Math.max(0, head - over), head).some((row) => says.test(row)),
  );
}

/**
 * How Claude Code draws a shell call in flight (2.1.331, its inline
 * renderer, seen in tmux): the tool and its command on a header row, then
 * the output's last lines hung from `⎿`, each further row indented five,
 * then the row that says it is still running: the lines above the tail and
 * the clock ("… +17 lines (21s)"), the clock alone ("(3s)"), the background
 * hint, or "Running…" before any output. A call that finished ends on
 * "(ctrl+o to expand)" or on its last line, with no clock. Its fullscreen
 * renderer shows only "$ <command> (8s · 9 lines)" under a "Running …"
 * header, no output, so nothing is read there.
 */
const SHELL_HEADER = /^\s*(?:[●⏺]\s*)?(?:Bash|PowerShell)\((.*)$/u;
const TAIL_FIRST = /^\s*⎿[ \u00a0]{1,2}(.*)$/u;
const TAIL_NEXT = /^ {5}(.*)$/;
const STILL_RUNNING = [
  /^\s*(?:… \+\d+ lines? )?\(\d+(?:\.\d+)?[hms]\b[^)]*\)/u,
  /^\s*\((?:ctrl|alt|cmd|meta|shift)\+\S+(?: \S+)* (?:to )?run in background\)\s*$/i,
];
const RUNNING_WORD = /^Running…/u;
/** How far under its header a call's `⎿` row may start: a long command wraps onto a second row. */
const HEADER_ROWS = 3;
/** The lines the chat shows, and the characters they may hold together. */
const TAIL_LINES = 3;
const TAIL_CHARS = 600;

/**
 * The output of the shell call in flight, off the rows above the spinner;
 * none when no call there is still running, or the screen shows no output
 * for it. The lowest call that is still running wins: a finished call's
 * lines above it are history.
 */
export function readCommandTail(rows: readonly string[]): ChatCommandTail | null {
  for (let index = rows.length - 1; index >= 0; index--) {
    const header = SHELL_HEADER.exec(rows[index] ?? '');
    if (!header) continue;
    const tail = tailUnder(rows, index + 1);
    if (tail === undefined) continue;
    const command =
      header[1]
        ?.replace(/\)\s*$/, '')
        .replace(/…$/u, '')
        .trim() ?? '';
    return { command: command === '' ? null : command, lines: tail };
  }
  return null;
}

/**
 * The lines under a call's header while it runs, its output's last lines
 * (none yet before it printed anything); `undefined` when it is not a call
 * in flight.
 */
function tailUnder(rows: readonly string[], from: number): string[] | undefined {
  let at = from;
  while (at < rows.length && at < from + HEADER_ROWS && !TAIL_FIRST.test(rows[at] ?? '')) at++;
  const first = TAIL_FIRST.exec(rows[at] ?? '');
  if (!first) return undefined;
  const lines = [first[1] ?? ''];
  for (at += 1; at < rows.length; at++) {
    const next = TAIL_NEXT.exec(rows[at] ?? '');
    if (!next) break;
    lines.push(next[1] ?? '');
  }
  const end = lines.findIndex((line) => STILL_RUNNING.some((running) => running.test(line)));
  if (end < 0) return lines.length === 1 && RUNNING_WORD.test(lines[0] ?? '') ? [] : undefined;
  return clip(
    lines
      .slice(0, end)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== '' && !RUNNING_WORD.test(line)),
  );
}

/** The last lines, and of them no more than the characters the chat holds, cut at the front. */
export function clip(lines: string[]): string[] {
  const last = lines.slice(-TAIL_LINES);
  let room = TAIL_CHARS;
  const kept: string[] = [];
  for (let index = last.length - 1; index >= 0 && room > 0; index--) {
    const chars = Array.from(last[index] ?? '');
    kept.unshift(chars.length > room ? `…${chars.slice(-room + 1).join('')}` : chars.join(''));
    room -= chars.length;
  }
  return kept;
}

/** Whether two readings say the same, so an unchanged screen publishes nothing. */
export function sameActivity(a: ChatActivity | null, b: ChatActivity | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.verb === b.verb &&
      a.detail === b.detail &&
      sameTail(a.tail, b.tail))
  );
}

function sameTail(a: ChatCommandTail | undefined, b: ChatCommandTail | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.command === b.command &&
    a.lines.length === b.lines.length &&
    a.lines.every((line, index) => line === b.lines[index])
  );
}
