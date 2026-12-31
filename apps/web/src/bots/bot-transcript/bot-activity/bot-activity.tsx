import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import { VisualCard } from '@oppenheimer/frontend-web';
import { useToolCallsShownInChat } from '../../hooks/use-tool-calls-shown';
import { BotMailDraftCard } from './bot-mail-draft-card';
import { BotTrace } from './bot-trace';

/**
 * A run of the bot's tool calls in its chat: the trace, then what any call
 * made that the reader should see in full, under it (a saved draft's card,
 * a visual).
 * What a step made is drawn here, so the turn maps messages and nothing else.
 * With the tool calls hidden (the wrench at the chat's top), the trace goes
 * and what the calls made stays: a draft its card, a visual its card. The
 * sessions they reached are the turn's to name (`sessionThreads`).
 */
export function BotActivity({
  steps,
  live = false,
}: {
  steps: readonly BotToolStep[];
  /** The turn is still running. */
  live?: boolean;
}) {
  const shown = useToolCallsShownInChat();
  const cards = steps.flatMap((step) => [
    ...(step.mailDraft
      ? [<BotMailDraftCard key={`${step.callId}-draft`} draft={step.mailDraft} />]
      : []),
    ...(step.visual ? [<VisualCard key={`${step.callId}-visual`} visual={step.visual} />] : []),
  ]);
  if (!shown && cards.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {shown ? <BotTrace steps={steps} live={live} /> : null}
      {cards}
    </div>
  );
}
