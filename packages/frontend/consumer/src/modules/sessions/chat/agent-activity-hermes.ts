import type { ChatActivity } from './agent-activity';
import { lowestRow } from './screen-rows';

/**
 * Hermes' screen (1.1.0): what it does while a turn runs, whether it asks
 * something, and whether it is back at its prompt. It shows no output of a
 * command in flight, and its transcript says itself how a turn ended.
 */

/**
 * The rule over its prompt while a turn runs: a braille spinner, what it does,
 * then for how long and the tokens, and the conversation's title at the end
 * (`── ⠼ 💻 tail -f wallet.js · 4s · ↓ 40 tok ───── Fix the wallet ─`).
 */
const WORKING = /^── [\u2801-\u28ff]+\s*(\S.*)$/u;
/** The rest of the rule, and the title in it. */
const RULE_END = /\s+─+(?:\s.*─)?\s*$/u;
const COUNTS = /^(.*?)\s+·\s+(\d+[hms][\dhms ]*(?:\s+·\s+.*)?)$/;
/** The mark of a call in what it does, which the chat draws as the call itself. */
const CALL_MARK = /^(?:\p{Extended_Pictographic}\uFE0F?|…)\s+/u;
const WAITING_MARK = /^⏳\s*/u;

/** How the panel over its prompt says which keys answer it. */
const HINT =
  /^\s*(?:↑\/↓ (?:to )?select, Enter to |type 1\/2\/3, or ↑\/↓ to select|type your answer and press Enter|(?:password|secret) hidden · Enter to skip|shown as you type · Enter to |type the value, Enter for |Enter to open in browser)/u;
/** What stands under that hint: the rule, a picture held, or the prompt with the mark of a wait. */
const UNDER_HINT = /^(?:─|\s\[📎|[⚠?✎🔐🔑⚙])/u;
/** The menu of its first run and its setup. */
const MENU = /^\s*↑↓ navigate\s+ENTER\/SPACE select/u;

/** The prompt, by its mark: at rest, or in a turn, where its own replies are headed `☤ Hermes`. */
const PROMPT = /^(?:(❯)|☤(?! Hermes\s*$))(?:\s|$)/u;

export function readHermes(rows: readonly string[]): ChatActivity | null {
  const at = lowestRow(rows, (row) => WORKING.test(row));
  const said = WORKING.exec(rows[at] ?? '')?.[1]?.replace(RULE_END, '');
  if (!said) return null;
  const [, doing = said, detail = null] = COUNTS.exec(said) ?? [];
  if (WAITING_MARK.test(doing)) return { verb: doing.replace(WAITING_MARK, ''), detail };
  // Its own words for a call, or a line of the reply, are in the chat already.
  return CALL_MARK.test(doing) ? { verb: null, detail: null } : { verb: doing, detail };
}

/** Whether the next keys answer a panel of its own over the prompt, or a menu. */
export function hermesAsks(rows: readonly string[]): boolean {
  return rows.some(
    (row, at) => MENU.test(row) || (HINT.test(row) && UNDER_HINT.test(rows[at + 1] ?? '')),
  );
}

/** Whether its prompt takes a message, with no turn running and nothing asked. */
export function hermesAtRest(rows: readonly string[]): boolean {
  const prompt = rows[lowestRow(rows, (row) => PROMPT.test(row))] ?? '';
  const resting = PROMPT.exec(prompt)?.[1] !== undefined;
  return resting && !rows.some((row) => WORKING.test(row)) && !hermesAsks(rows);
}
