import {
  ChatReaction,
  ChatUserMessage,
  IconButton,
  MessageTrail,
} from '@oppenheimer/design-system-web';
import { RotateCcw } from '@oppenheimer/design-system-web/icons';
import {
  CopyTextButton,
  dateFormatter,
  formatTimeAway,
  MessageReactButton,
  useLocale,
} from '@oppenheimer/frontend-web';
import {
  type BotAttachment,
  type BotSubagentProgress,
  botModelOf,
} from '@oppenheimer/shared/schemas/bot';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotActivity } from '@/features/bots/components/bot-activity';
import { BotEventLine } from '@/features/bots/components/bot-event-line';
import { BotMessageText } from '@/features/bots/components/bot-message-text';
import { BotReply } from '@/features/bots/components/bot-reply';
import { BotSteerMessage } from '@/features/bots/components/bot-steer-message';
import { BotTurnFailure } from '@/features/bots/components/bot-turn-failure';
import { BotTurnLiveLine } from '@/features/bots/components/bot-turn-live-line';
import { useToolCallsShownInChat } from '@/features/bots/hooks/use-tool-calls-shown';
import {
  type ChatTurnBlock,
  compactTokens,
  replyText,
  turnDurationMs,
  turnPhase,
  turnTrail,
} from '@/features/bots/lib/chat-turns';
import { reactionEffect } from '@/features/bots/lib/reaction-effects';

/**
 * One turn of the chat: your message as a bubble on the right, its time and
 * copy on hover; then the bot's answer unboxed across the column: a quiet
 * trace line per tool call, each opening to what it returned, and what it
 * said, as markdown, the words it is still writing with the write head after
 * them. While it runs, a live line says what it is doing, with its clock,
 * and the subagents a running `delegate` call has at work under it. Once it
 * has ended, a trail copies the answer, offers Retry on the newest turn, and
 * says how long it worked, its model and the tokens it took (Stopped first
 * when someone pressed Stop); a failure says why and what helps
 * (`BotTurnFailure`). The images your message carried sit above its bubble,
 * and the ones the bot showed (`show_image`) in its answer where it showed
 * them, both drawn by `images`, which reads them. A message you steered in
 * while it worked sits in the answer where the bot took it
 * (`BotSteerMessage`). Work the turn started that still runs after it is the
 * caller's to draw (`working`), in place of the live line; a turn queued
 * behind the one the bot is on draws neither (`current`), so the chat shows
 * one live line at a time; a turn that never reached its model has no trail,
 * and neither does one that only ran tools while the chat hides them.
 *
 * Hidden tool calls (the default) make the chat read like a messenger: no
 * trace, a live line that only says the bot is thinking (no call named, no
 * clock, no subagents) and goes once its words stream in, and a trail of
 * actions with no time, model or tokens. What each view draws is decided
 * once, in `turnTrail` and `liveLineFor`.
 *
 * You react to your message from its actions, and to the bot's answer from
 * its trail, which reacts to its last words (`onReact`): a pill of quick
 * reactions, "+" for every emoji. A reaction sits on your bubble's lower
 * edge, and under the bot's words it answers; tapping it takes it back.
 * The bot's own reaction to your message (its `react` tool) sits beside
 * yours on the bubble, and is the bot's to take back; one that lands while
 * the turn is on screen plays its emoji's effect once (`reactionEffect`).
 */
export function BotTurn({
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
  /** The images a message carried, yours or the bot's, as the section that reads them draws them. */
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
  const { t } = useTranslation();
  const locale = useLocale();
  const { turn } = block;
  const time = dateFormatter(locale, { timeStyle: 'short' });
  const phase = turn ? turnPhase(turn, block.answer.length > 0 || Boolean(live)) : null;
  const active = turn?.isActive ?? false;
  const text = replyText(block);
  // Queued behind the turn the bot is on: the chat draws one live line, that turn's.
  const behind = active && !current;
  // A turn that ended without a word or a token never reached its model: nothing to trail.
  const tokens = turn ? turn.inputTokens + turn.outputTokens : 0;
  const silent = phase === 'completed' && block.answer.length === 0 && tokens === 0;
  const toolCallsShown = useToolCallsShownInChat();
  // The bot's reactions already there when the turn appeared stay still; one that lands while it is on screen plays its effect.
  const [reactedOnArrival] = useState(
    () =>
      new Set(block.asked.filter((message) => message.botReaction).map((message) => message.id)),
  );
  const trail = turnTrail(block, phase, toolCallsShown, Boolean(onRetry));
  const ran = turn ? turnDurationMs(turn) : null;
  // The trail's reaction is to the bot's last words in the turn.
  const lastWords = [...block.answer]
    .reverse()
    .find((message) => message.role === 'assistant' && message.content);
  const reactionOf = (message: { id: string; reaction: string | null }) =>
    message.reaction && onReact ? (
      <ChatReaction
        emoji={message.reaction}
        aria-label={t('common.chat.emoji.removeReaction', { emoji: message.reaction })}
        title={t('common.chat.emoji.removeReaction', { emoji: message.reaction })}
        onClick={() => onReact(message.id, null)}
      />
    ) : undefined;
  const meta = turn
    ? [
        phase === 'cancelled' ? t('bots.chat.turn.stopped') : null,
        ran !== null ? t('bots.chat.workedFor', { time: formatTimeAway(ran, locale) }) : null,
        botModelOf(turn.provider, turn.model)?.label ?? turn.model,
        tokens > 0 ? t('bots.chat.tokens', { count: tokens, tokens: compactTokens(tokens) }) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  return (
    <div className="flex flex-col gap-4.5">
      {block.asked.map((message) =>
        message.role === 'event' ? (
          <BotEventLine key={message.id} message={message} />
        ) : (
          <ChatUserMessage
            key={message.id}
            tone="wash"
            data-message-id={message.id}
            time={time.format(message.createdAt)}
            actions={
              <>
                {onReact ? (
                  <MessageReactButton
                    align="end"
                    selected={message.reaction}
                    onReact={(emoji) => onReact(message.id, emoji)}
                  />
                ) : null}
                {message.content ? (
                  <CopyTextButton text={message.content} label={t('bots.chat.copyMessage')} />
                ) : null}
              </>
            }
            reaction={
              message.botReaction || (message.reaction && onReact) ? (
                <span className="flex gap-1">
                  {message.botReaction ? (
                    <ChatReaction
                      emoji={message.botReaction}
                      className={
                        reactedOnArrival.has(message.id)
                          ? undefined
                          : `reaction-fx reaction-fx-${reactionEffect(message.botReaction)}`
                      }
                      aria-label={t('bots.chat.botReacted', { emoji: message.botReaction })}
                      title={t('bots.chat.botReacted', { emoji: message.botReaction })}
                    />
                  ) : null}
                  {reactionOf(message)}
                </span>
              ) : undefined
            }
            attachments={message.attachments.length > 0 ? images(message.attachments) : undefined}
          >
            {message.content ? (
              <BotMessageText text={message.content} describeCommand={describeCommand} />
            ) : null}
          </ChatUserMessage>
        ),
      )}
      <div
        data-slot="bot-turn"
        data-phase={phase ?? undefined}
        className="group/turn flex flex-col gap-3"
      >
        {block.answer.map((message) =>
          message.role === 'activity' ? (
            <BotActivity key={message.id} steps={message.steps} live={active} />
          ) : message.role === 'event' ? (
            <BotEventLine key={message.id} message={message} />
          ) : message.role === 'user' ? (
            <BotSteerMessage
              key={message.id}
              message={message}
              time={time.format(message.createdAt)}
              describeCommand={describeCommand}
            />
          ) : message.attachments.length > 0 || message.reaction ? (
            <div key={message.id} className="flex flex-col gap-3">
              {message.content ? <BotReply content={message.content} /> : null}
              {message.attachments.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">{images(message.attachments)}</div>
              ) : null}
              {message.reaction ? <div className="flex">{reactionOf(message)}</div> : null}
            </div>
          ) : (
            <BotReply key={message.id} content={message.content} />
          ),
        )}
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
            turn={turn}
            onRetry={onRetry}
            retrying={retrying}
            onOpenProviders={onOpenProviders}
          />
        ) : null}
        {turn && !active && !silent && trail ? (
          <MessageTrail
            className={trail.actions === 'onHover' ? ON_HOVER : undefined}
            actions={
              <>
                {lastWords && onReact ? (
                  <MessageReactButton
                    align="start"
                    selected={lastWords.reaction}
                    onReact={(emoji) => onReact(lastWords.id, emoji)}
                  />
                ) : null}
                {text ? <CopyTextButton text={text} label={t('bots.chat.copyReply')} /> : null}
                {onRetry && phase !== 'failed' ? (
                  <IconButton
                    size="xs"
                    shape="square"
                    aria-label={t('bots.chat.retry')}
                    title={t('bots.chat.retry')}
                    disabled={retrying}
                    onClick={onRetry}
                  >
                    <RotateCcw aria-hidden />
                  </IconButton>
                ) : null}
              </>
            }
            meta={
              trail.meta === 'full'
                ? meta
                : trail.meta === 'stopped'
                  ? t('bots.chat.turn.stopped')
                  : undefined
            }
          />
        ) : null}
      </div>
    </div>
  );
}

/** A trail shown only while the turn is hovered or holds focus (`TrailView`'s `onHover`). */
const ON_HOVER =
  'opacity-0 transition-opacity duration-fast group-hover/turn:opacity-100 group-focus-within/turn:opacity-100';
