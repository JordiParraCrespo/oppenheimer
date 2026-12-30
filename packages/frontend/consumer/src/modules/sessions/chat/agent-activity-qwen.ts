import type { ChatActivity, ChatCommandTail } from './agent-activity';
import { lowestRow } from './screen-rows';

/**
 * Qwen Code's screen (0.35.0): what it does while a turn runs, whether it is
 * back at its prompt, and why the turn failed, which its transcript never says.
 */

/**
 * The line over its prompt while a turn runs: a frame of dots, a phrase now
 * and then, how long, the tokens, and the key that stops it
 * (`.. (6s · ↓ 34 tokens · esc to cancel)`).
 */
const WORKING =
  /^\s*\.{0,3}\s*(\S.*?)?(?:…|\.\.\.)?\s*\((\d+[hms][^()]*?)\s+·\s+esc to cancel\)\s*$/u;
/** The footer under its prompt while a turn runs. */
const STEER = /^\s*Enter to steer\b/;
const CONFIRMING = /^\W*Waiting for user confirmation\b/u;
/** A request that failed: why, and the line that says when it goes again. */
const FAILED = /^ {2}✕\s+(\S.*)$/u;
const RETRYING = /^ {2}↻\s+Retrying in (\d+) seconds?\S*\s+\(attempt (\d+\/\d+)\)/u;
/** What it puts after the reason, for a person at the terminal. */
const FAILED_HINT = /\s*\((?:Retrying in|Press Ctrl\+Y)\b.*$/;
/** How many rows a reason may take, wrapped on a narrow screen. */
const FAILED_ROWS = 8;
/** What the person sent, over what came of it, and its box: marked `*` in full access. */
const PROMPT = /^\s*[>*](?:\s|$)/;
const RULE = /^\s*─{8,}/u;
/** The scroll bar it draws at the right edge of a screen that has gone on past its rows. */
const SCROLL_BAR = /\s*█\s*$/u;

/** A shell call in flight: a frame of dots where a finished one has its mark, and its clock at the right edge. */
const SHELL = /^ {2}[. ]{1,3}Shell\s+(\S.*?)(?:\s{2,}\d+[hms][\dhms ]*)?$/;
/** The rows under it, its command going on and then what it printed. */
const UNDER = /^ {4}(\s*\S.*)$/;
/** The size of what it printed so far, which ends the block. */
const SIZE = /^(?:\+\d+ lines? )?[\d.]+ [KMG]?B$/;
/** What the call is for, which it puts in brackets after the command. */
const PURPOSE = /\s*\([^()]*\)\s*$/;

const unbarred = (rows: readonly string[]) => rows.map((row) => row.replace(SCROLL_BAR, ''));

/** The reason on the row `at` and those it wrapped onto, without its hint. */
function reasonAt(rows: readonly string[], at: number): string | null {
  const first = FAILED.exec(rows[at] ?? '')?.[1];
  if (!first) return null;
  let reason = first.trim();
  for (const row of rows.slice(at + 1, at + FAILED_ROWS)) {
    const more = UNDER.exec(row)?.[1]?.trim();
    if (!more) break;
    reason = `${reason} ${more}`;
  }
  return reason.replace(FAILED_HINT, '').trim();
}

function shellTail(rows: readonly string[]): ChatCommandTail | null {
  const size = lowestRow(rows, (row) => SIZE.test(row.trim()));
  const at = lowestRow(rows.slice(0, Math.max(0, size)), (row) => SHELL.test(row));
  if (at < 0) return null;
  const under = rows.slice(at + 1, size).filter((row) => row.trim() !== '');
  if (!under.every((row) => UNDER.test(row))) return null;
  const { command, rows: taken } = commandOf(SHELL.exec(rows[at] ?? '')?.[1] ?? '', under);
  return { command, lines: under.slice(taken).map((row) => row.slice(4)) };
}

/**
 * The command a call's first row starts, and how many of the rows under it it
 * wrapped onto: up to the brackets that say what it is for, or none when it
 * has none and what follows may be its output.
 */
function commandOf(first: string, under: readonly string[]): { command: string; rows: number } {
  let command = first.trim();
  for (let taken = 0; taken <= under.length; taken++) {
    if (PURPOSE.test(command)) return { command: command.replace(PURPOSE, ''), rows: taken };
    command = `${command} ${under[taken]?.trim() ?? ''}`;
  }
  return { command: first.trim(), rows: 0 };
}

export function readQwen(
  screen: readonly string[],
  clip: (lines: string[]) => string[],
): ChatActivity | null {
  const rows = unbarred(screen);
  const at = lowestRow(rows, (row) => WORKING.test(row));
  if (at < 0) return null;
  const [, phrase, clock] = WORKING.exec(rows[at] ?? '') ?? [];
  const over = rows.slice(0, at);
  const retryAt = lowestRow(over, (row) => row.trim() !== '');
  const retry = RETRYING.exec(over[retryAt] ?? '');
  if (retry) {
    const why = reasonAt(
      over,
      lowestRow(over, (row) => FAILED.test(row)),
    );
    if (why)
      return {
        verb: why.replace(/\.$/, ''),
        detail: `retrying in ${retry[1]}s · attempt ${retry[2]}`,
      };
  }
  const tail = shellTail(over);
  const said = {
    verb: phrase ?? null,
    detail: phrase ? (clock?.replace(/\s+/g, ' ') ?? null) : null,
  };
  if (tail) return { ...said, tail: { ...tail, lines: clip(tail.lines) } };
  // At work with no phrase is still at work, which null would deny.
  return said;
}

/** Whether its prompt is drawn, between its rules, with no turn running and nothing asked. */
export function qwenAtRest(screen: readonly string[]): boolean {
  const rows = unbarred(screen);
  const prompted = rows.some((row, index) => PROMPT.test(row) && RULE.test(rows[index - 1] ?? ''));
  return (
    prompted && !rows.some((row) => WORKING.test(row) || STEER.test(row) || CONFIRMING.test(row))
  );
}

/** The box with nothing typed in it. */
const EMPTY_BOX = /^\s*[>*]\s+Type your message\b/;

/** Why the last turn on the screen failed; none when it did not. */
export function qwenFailure(screen: readonly string[]): string | null {
  const rows = unbarred(screen);
  const box = lowestRow(rows, (row, index) => PROMPT.test(row) && RULE.test(rows[index - 1] ?? ''));
  const turn = lowestRow(rows.slice(0, Math.max(0, box)), (row) => PROMPT.test(row));
  // A turn stopped before its first word leaves the screen, its message back
  // in the box: the lowest turn drawn is the one before it.
  if (turn < 0 || !EMPTY_BOX.test(rows[box] ?? '')) return null;
  const at = lowestRow(rows.slice(turn, box), (row) => FAILED.test(row));
  const reason = at < 0 ? null : reasonAt(rows, turn + at);
  return reason?.replace(/^\[(?:API Error: )?(.*)\]$/, '$1') ?? null;
}
