/**
 * How each agent says, on the last rows of its screen, that the next keys
 * answer a question of its own: a permission, a choice, a folder to trust, a
 * key to use. A message typed then is lost, and its Enter takes whatever the
 * cursor is on, a permission's "Yes" included. An agent not here is never read
 * as asking.
 */
const ANSWERS: Record<string, RegExp> = {
  'claude-code': /\benter to (?:confirm|continue|select)\b|\besc to cancel\b|[([]\s*y\/n\s*[)\]]/i,
  codex: /\benter to (?:confirm|continue|submit answer)\b|\besc to cancel\b/i,
  opencode: /⇆ select\b|\besc dismiss\s*$|^\s*(?:┃\s*)?enter confirm\s+esc cancel\s*$/u,
  antigravity: /^\s*(?:Keyboard: )?(?:↑\/↓ Navigate|enter (?:Select|Submit)\b(?! · tab))/u,
  // At a question or a permission, with its own words being typed, or with the
  // conversation scrolled while one stands.
  grok: /^\s*(?:\d(?:\/\d)?:select|Tab:(?:next answer|permission)|Enter:submit)\b/,
  qwen: /^\W*Waiting for user confirmation\b|^\s*↑\/↓: Navigate\b/u,
};
const ANSWER_ROWS = 4;

/** Whether `agent`'s screen ends on a question that takes the next key as its answer; one not named reads as Claude Code. */
export function asksOnScreen(rows: readonly string[], agent = 'claude-code'): boolean {
  const answers = Object.hasOwn(ANSWERS, agent) ? ANSWERS[agent] : undefined;
  if (!answers) return false;
  const drawn = rows.filter((row) => row.trim() !== '');
  return drawn.slice(-ANSWER_ROWS).some((row) => answers.test(row));
}
