import type { ChatTurn } from '@oppenheimer/frontend-consumer';
import { answerTextOf, blocksOf } from '../../../lib/chat-blocks';

/** The preview draws three lines, so a long reply is cut well past them before its markdown is read. */
const PREVIEW_CHARS = 600;

/** A code fence or a table's row: on one line, their marks would read as words. */
const LAID_OUT = /^\s*(```|~~~|\|)/m;

/** Whether a reply's start holds a block that only reads as its words in a preview. */
export function hasLaidOutBlock(source: string): boolean {
  return LAID_OUT.test(source);
}

/** A prompt's first line. The transcript's reader trims a prompt and drops one with no words, so there is one. */
export function firstLine(text: string): string {
  return text.split('\n', 1)[0].trim();
}

/**
 * The start of what the agent answered, as markdown: a settled turn's answer,
 * else the last thing it said, which is all there is while it works or when
 * it was stopped. Empty while it has said nothing.
 */
export function replyStart(turn: ChatTurn): string {
  const answer = turn.working ? '' : answerTextOf(blocksOf(turn));
  const said = turn.steps.flatMap((step) => (step.kind === 'reply' ? [step.text] : []));
  // By code points, so an emoji at the cut is kept or dropped whole.
  return [...(answer || said.at(-1) || '')].slice(0, PREVIEW_CHARS).join('');
}
