import { type ChatTurnBlock, type TurnPhase } from '@oppenheimer/frontend-consumer';

/**
 * The line under a finished turn. `full`: Stopped, how long it worked, its
 * model and tokens. `stopped`: Stopped alone. `retry`: no words, only Retry.
 */
export type TrailLine = 'full' | 'stopped' | 'retry';

/**
 * The one decision of what a finished turn trails, in each of the chat's
 * two views, and where its Retry goes. With the tool calls shown, the full
 * line. Hidden, the chat reads like a messenger: only a stopped turn has a
 * line, since Stopped is the one thing it has to say. Retry stands on the line
 * where there is one; else it is with the actions of the bot's last words
 * (`retryOn`, their id), and a completed turn that said nothing keeps a line
 * for it alone.
 */
export function turnTrail(
  block: ChatTurnBlock,
  phase: TurnPhase | null,
  toolCallsShown: boolean,
  retryable: boolean,
): { line: TrailLine | null; retryOn: string | null } {
  if (toolCallsShown) return { line: 'full', retryOn: null };
  if (phase === 'cancelled') return { line: 'stopped', retryOn: null };
  if (phase !== 'completed' || !retryable) return { line: null, retryOn: null };
  const lastWords = block.answer
    .filter((message) => message.role === 'assistant' && message.content)
    .at(-1);
  return lastWords ? { line: null, retryOn: lastWords.id } : { line: 'retry', retryOn: null };
}

/** A token count the way the trail prints it: "840", "3.1k", "12k". */
export function compactTokens(count: number): string {
  if (count < 1000) return String(count);
  const thousands = count / 1000;
  return `${thousands < 10 ? thousands.toFixed(1).replace(/\.0$/, '') : Math.round(thousands)}k`;
}
