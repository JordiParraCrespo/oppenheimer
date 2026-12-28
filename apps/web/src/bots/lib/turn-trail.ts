import { type ChatTurnBlock, type TurnPhase } from '@oppenheimer/frontend-consumer';

/**
 * What a finished turn's trail draws: which words it says (`meta`), and
 * whether its actions (Copy, React, Retry) stand there or wait for a hover
 * or a focus, as they do under your bubble; `null` for no trail.
 */
export interface TrailView {
  /** `full`: Stopped, how long it worked, its model and tokens. `stopped`: Stopped alone. */
  meta: 'full' | 'stopped' | 'none';
  actions: 'always' | 'onHover';
}

/**
 * The one decision of what a finished turn trails, in each of the chat's
 * two views. With the tool calls shown, all of it, always. Hidden, the chat
 * reads like a messenger: no time, model or tokens, the actions on hover;
 * a stopped turn keeps Stopped, standing with its actions, since that is the
 * one thing it has to say. A completed turn that did nothing but run tools
 * has said nothing to trail: only the newest keeps one, for its Retry.
 */
export function turnTrail(
  block: ChatTurnBlock,
  phase: TurnPhase | null,
  toolCallsShown: boolean,
  retryable: boolean,
): TrailView | null {
  if (toolCallsShown) return { meta: 'full', actions: 'always' };
  if (phase === 'cancelled') return { meta: 'stopped', actions: 'always' };
  const onlyRanTools =
    phase === 'completed' &&
    block.answer.length > 0 &&
    block.answer.every((message) => message.role === 'activity');
  if (onlyRanTools && !retryable) return null;
  return { meta: 'none', actions: 'onHover' };
}

/** A token count the way the trail prints it: "840", "3.1k", "12k". */
export function compactTokens(count: number): string {
  if (count < 1000) return String(count);
  const thousands = count / 1000;
  return `${thousands < 10 ? thousands.toFixed(1).replace(/\.0$/, '') : Math.round(thousands)}k`;
}
