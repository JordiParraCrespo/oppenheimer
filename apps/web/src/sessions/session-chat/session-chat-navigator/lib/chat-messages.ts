import { answerTextOf, blocksOf, type ChatTurn } from '@oppenheimer/frontend-consumer';

/**
 * What the agent answered, as markdown: a settled turn's answer, else the
 * last thing it said, which is all there is while it works or when it was
 * stopped. Empty while it has said nothing.
 */
export function replyOf(turn: ChatTurn): string {
  const answer = turn.working ? '' : answerTextOf(blocksOf(turn));
  const said = turn.steps.flatMap((step) => (step.kind === 'reply' ? [step.text] : []));
  return answer || said.at(-1) || '';
}
