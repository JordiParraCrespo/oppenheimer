import { type BotToolStep, sessionsOf } from '@oppenheimer/frontend-consumer';
import { VisualCard } from '@oppenheimer/frontend-web';
import { useToolCallsShownInChat } from '../../hooks/use-tool-calls-shown';
import { SessionLine } from '../../session-line/session-line';
import { BotMailDraftCard } from './bot-mail-draft-card';
import { BotTrace } from './bot-trace';

/**
 * A run of the bot's tool calls in its chat: the trace, then what any call
 * made that the reader should see in full, under it (a saved draft's card,
 * a visual).
 * What a step made is drawn here, so the turn maps messages and nothing else.
 * With the tool calls hidden (the wrench in the chat's bar), the trace goes
 * and what the calls made stays: a session one started keeps its
 * line, a draft its card, a visual its card.
 */
export function BotActivity({
  steps,
  live = false,
  named = [],
}: {
  steps: readonly BotToolStep[];
  /** The turn is still running. */
  live?: boolean;
  /** The sessions the turn's own line already names, not named again here. */
  named?: readonly string[];
}) {
  const shown = useToolCallsShownInChat();
  const sessions = shown ? [] : sessionsOf(steps).filter((id) => !named.includes(id));
  const cards = steps.flatMap((step) => [
    ...(step.mailDraft
      ? [<BotMailDraftCard key={`${step.callId}-draft`} draft={step.mailDraft} />]
      : []),
    ...(step.visual ? [<VisualCard key={`${step.callId}-visual`} visual={step.visual} />] : []),
  ]);
  if (!shown && sessions.length === 0 && cards.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {shown ? <BotTrace steps={steps} live={live} /> : null}
      {sessions.length > 0 ? (
        <SessionLine sessions={sessions.map((sessionId) => ({ sessionId }))} />
      ) : null}
      {cards}
    </div>
  );
}
