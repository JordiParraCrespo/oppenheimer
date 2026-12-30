import type { ChatActivity } from './agent-activity';
import { lowestRow } from './screen-column';

/**
 * Grok's screen (1.0.122): what it does while a turn runs, and whether it is
 * back at its prompt. It shows no output of a command in flight, and its
 * transcript says itself how a turn ended, but for one stopped before it wrote
 * anything.
 */

/**
 * The line over its prompt while a turn runs: a braille spinner, what it does
 * and for how long, then the turn's own clock, its tokens and a button that
 * stops it (`⠙ Waiting for response… 2.4s      2.4s ⇣1.33k [stop]`). While it
 * asks something a `◆` stands where the spinner does.
 */
const WORKING =
  /^\s*[\u2801-\u28ff]\s+(\S.*?)\s*…(?:\s+[\dhms. ]+?)?\s{2,}[\dhms. ]+\s+⇣\S+\s.*\[stop\]\s*$/u;
/** A refused request it tries again: why, and which try this is. */
const RETRYING = /^(.+?)\s+\|\s+Retrying \(attempt (\d+)\)$/;
/** The button and the key that stop a turn. */
const STOPPABLE = /\[stop\]\s*$|\bCtrl\+c:cancel\b/;
/** The footer under its prompt, empty, with words in it, or with a suggestion. */
const PROMPT_FOOTER = /^\s*(?:Shift\+Tab:mode|Enter:send|Tab\/→:accept suggestion)\b/u;

export function readGrok(rows: readonly string[]): ChatActivity | null {
  const said = WORKING.exec(rows[lowestRow(rows, (row) => WORKING.test(row))] ?? '')?.[1];
  if (!said) return null;
  const retry = RETRYING.exec(said);
  return retry
    ? { verb: retry[1] ?? said, detail: `retrying · attempt ${retry[2]}` }
    : { verb: said, detail: null };
}

/** Whether its prompt takes a message, with no turn running and nothing asked. */
export function grokAtRest(rows: readonly string[]): boolean {
  const footer = rows[lowestRow(rows, (row) => row.trim() !== '')] ?? '';
  return PROMPT_FOOTER.test(footer) && !rows.some((row) => STOPPABLE.test(row));
}
