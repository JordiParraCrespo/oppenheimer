import { BOT_PROVIDER_CATALOG, type BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { BotTurnLive } from '@/features/bots/components/bot-turn-live';
import { useToolCallsShownInChat } from '@/features/bots/hooks/use-tool-calls-shown';
import { type ChatTurnBlock, liveLineFor } from '@/features/bots/lib/chat-turns';
import { runningStep } from '@/features/bots/lib/tool-activity';

/**
 * What the turn the bot is on is doing now: the work it started that still
 * runs (`working`), else its live line (`BotTurnLive`), as `liveLineFor`
 * decides it; nothing once it has ended. `BotTurn` draws it under the turn's
 * answer; when turns queue behind it (an event that came in while it ran),
 * the transcript draws it under them instead, so it stays the chat's last line.
 */
export function BotTurnLiveLine({
  block,
  live,
  working,
  waitingOn,
  subagents,
}: {
  block: ChatTurnBlock;
  /** The words streaming in for this turn, if any. */
  live: string | undefined;
  /** What still runs for this turn after it, drawn in place of the live line. */
  working?: ReactNode;
  /** Why the turn waits to try a refused call again; none while it does not. */
  waitingOn?: 'rate_limit' | 'unavailable';
  /** Where each running `delegate` call's children are, by the call's id. */
  subagents: Readonly<Record<string, readonly BotSubagentProgress[]>>;
}) {
  const toolCallsShown = useToolCallsShownInChat();
  const { turn } = block;
  if (working) return working;
  if (!turn?.isActive) return null;
  const line = liveLineFor(toolCallsShown, {
    step: runningStep(block.answer),
    subagents,
    startedAt: turn.startedAt,
    writing: Boolean(live),
  });
  if (!line) return null;
  return (
    <BotTurnLive
      queued={turn.status === 'queued'}
      step={line.step}
      subagents={line.subagents}
      writing={Boolean(live)}
      waitingOn={waitingOn}
      provider={BOT_PROVIDER_CATALOG[turn.provider].label}
      since={line.since}
      seed={turn.startedAt?.getTime() ?? 0}
    />
  );
}
