import {
  type ChatTurnBlock,
  type SessionThread,
  sessionThreads,
  turnPhase,
} from '@oppenheimer/frontend-consumer';
import { type BotAttachment, type BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import type { ReactElement, ReactNode } from 'react';
import { useToolCallsShownInChat } from '../hooks/use-tool-calls-shown';
import { turnTrail } from '../lib/turn-trail';
import { SessionLine } from '../session-line/session-line';
import { BotAnswerMessage } from './bot-answer-message';
import { BotAskedMessage } from './bot-asked-message';
import { BotReply } from './bot-reply';
import { BotTurnFailure } from './bot-turn-failure';
import { BotTurnLiveLine } from './bot-turn-live-line/bot-turn-live-line';
import { BotTurnTrail } from './bot-turn-trail';

const sessionLine = (thread: SessionThread | null | undefined) =>
  thread ? <SessionLine key={thread.key} sessions={thread.sessions} /> : null;

/**
 * One turn of the chat: what opened it (`BotAskedMessage`); then the bot's
 * answer unboxed across the column, piece by piece (`BotAnswerMessage`), the
 * words it is still writing with the write head after them. While it runs, a
 * live line says what it is doing, with its clock, and the subagents a
 * running `delegate` call has at work under it. Once it has ended, a trail
 * (`BotTurnTrail`) where `turnTrail` gives it a line; a failure says why and what helps (`BotTurnFailure`).
 * Work the turn started that still runs after it is the
 * caller's to draw (`working`), in place of the live line; a turn queued
 * behind the one the bot is on draws neither (`current`), so the chat shows
 * one live line at a time; a turn that never reached its model has no trail,
 * and neither does one that only ran tools while the chat hides them.
 *
 * Hidden tool calls (the default) make the chat read like a messenger: no
 * trace, a live line that only says the bot is thinking (no call named, no
 * clock, no subagents) and goes once its words stream in, and no trail under a
 * finished reply, whose actions float over its words: only a stopped turn keeps
 * one (Stopped), and a newest turn that said nothing (its Retry).
 *
 * In both views, what the bot says after it exchanged something with a session
 * stands under a line naming that session (`SessionLine`, placed by
 * `sessionThreads`). What each view draws is decided once, in `turnTrail` and
 * `liveLineFor`.
 */
export function BotTurn({
  homeHostLink,
  block,
  live,
  current,
  working,
  waitingOn,
  subagents,
  images,
  onRetry,
  retrying = false,
  onOpenProviders,
  onReact,
  describeCommand,
}: {
  /** The link to the bot's Home host page, where a host that blocks it is changed. */
  homeHostLink: ReactElement;
  block: ChatTurnBlock;
  live: string | undefined;
  /**
   * Whether this turn draws the live line: the turn the bot is on (the running
   * one, else the oldest queued), unless turns queue under it, when the
   * transcript draws the line below them (`BotTurnLiveLine`).
   */
  current: boolean;
  /**
   * What still runs for this turn after it, drawn in place of its own live
   * line: an approved call the turn said it is on (`ApprovedCallLive`).
   */
  working?: ReactNode;
  /** Why the running turn waits to try a refused call again; none while it does not. */
  waitingOn?: 'rate_limit' | 'unavailable';
  /** Where each running `delegate` call's children are, by the call's id. */
  subagents: Readonly<Record<string, readonly BotSubagentProgress[]>>;
  /** The images a message carried, yours or the bot's, drawn by the component that reads them. */
  images: (attachments: readonly BotAttachment[]) => ReactNode;
  /** Sends your last message again; only the newest turn, once it has ended. */
  onRetry?: () => void;
  retrying?: boolean;
  /** Opens Settings → Model providers, where a refused key or sign-in is fixed. */
  onOpenProviders?: () => void;
  /** Sets your reaction to a message of yours or the bot's words; null takes it back. */
  onReact?: (messageId: string, emoji: string | null) => void;
  /** What a `/command` your message starts with does, shown on its mark. */
  describeCommand?: (command: string) => string | undefined;
}) {
  const { turn } = block;
  const phase = turn ? turnPhase(turn, block.answer.length > 0 || Boolean(live)) : null;
  const active = turn?.isActive ?? false;
  // Queued behind the turn the bot is on: the chat draws one live line, that turn's.
  const behind = active && !current;
  // A turn that ended without a word or a token never reached its model: nothing to trail.
  const tokens = turn ? turn.inputTokens + turn.outputTokens : 0;
  const silent = phase === 'completed' && block.answer.length === 0 && tokens === 0;
  const toolCallsShown = useToolCallsShownInChat();
  const threads = sessionThreads(block, Boolean(live));
  const { line, retryOn } = turnTrail(block, phase, toolCallsShown, Boolean(onRetry));

  return (
    <div className="flex flex-col gap-4.5">
      {block.asked.map((message) => (
        <BotAskedMessage
          key={message.id}
          message={message}
          images={images}
          onReact={onReact}
          describeCommand={describeCommand}
        />
      ))}
      <div
        data-slot="bot-turn"
        data-phase={phase ?? undefined}
        className="group/turn flex flex-col gap-3"
      >
        {/* One list, so a line keeps its fold and its focus as the words under it are stored. */}
        {[
          ...block.answer.flatMap((message) => [
            sessionLine(threads.over.get(message.id)),
            <BotAnswerMessage
              key={message.id}
              message={message}
              live={active}
              images={images}
              onReact={onReact}
              onRetry={message.id === retryOn ? onRetry : undefined}
              retrying={retrying}
              describeCommand={describeCommand}
            />,
          ]),
          sessionLine(threads.after),
        ]}
        {live ? <BotReply content={live} streaming /> : null}
        {behind ? null : (
          <BotTurnLiveLine
            block={block}
            live={live}
            working={working}
            waitingOn={waitingOn}
            subagents={subagents}
          />
        )}
        {turn && phase === 'failed' ? (
          <BotTurnFailure
            homeHostLink={homeHostLink}
            turn={turn}
            onRetry={onRetry}
            retrying={retrying}
            onOpenProviders={onOpenProviders}
          />
        ) : null}
        {turn && !active && !silent && line ? (
          <BotTurnTrail turn={turn} line={line} onRetry={onRetry} retrying={retrying} />
        ) : null}
      </div>
    </div>
  );
}
