import { Button, ChatMarker, ChatTranscript } from '@oppenheimer/design-system-web';
import { LoaderCircle } from '@oppenheimer/design-system-web/icons';
import {
  chatTurns,
  greets,
  markersBefore,
  newestSentId,
  runningApprovedCalls,
  visibleTurns,
} from '@oppenheimer/frontend-consumer';
import {
  useBotLive,
  useReactToBotMessage,
  useSuspenseBotConversation,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link, useNavigate } from '@tanstack/react-router';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useToolCallsShownInChat } from '../hooks/use-tool-calls-shown';
import { leadingCommand } from '../lib/slash-menu';
import { ApprovalEventLine } from './approval-event-line';
import { ApprovedCallLive } from './approved-call-live';
import { BotChatNavigator } from './bot-chat-navigator/bot-chat-navigator';
import { BotEventLine } from './bot-event-line/bot-event-line';
import { BotMessageImages } from './bot-message-images';
import { BotTurn } from './bot-turn';
import { BotTurnLiveLine } from './bot-turn-live-line/bot-turn-live-line';
import { BotTurnMarkers } from './bot-turn-markers';
import { useChatEffects } from './hooks/use-chat-effects';
import { useCommandDescription } from './hooks/use-command-description';
import { useOlderOnScrollUp } from './hooks/use-older-on-scroll-up';
import { useRetryLast } from './hooks/use-retry-last';

/**
 * The chat itself: every turn as you sent it and as the bot answered, live
 * while one runs, its live line always the chat's last (under any turn queued
 * behind it), with a marker where the day changes or the next turn runs
 * on another model. Before the first message, the bot's hello. It keeps the
 * bot's stream open while it is on screen, so text arrives as the bot writes
 * it and each stored message the moment it lands. A Needs input card decided
 * while the chat is open, here or elsewhere, is drawn as its decided line at
 * once, until the stored line takes its place; an approved call still running
 * is held under the turn its yes opened. Once the newest turn has ended,
 * Retry sends your last message again. While the tool calls are hidden, a
 * routine run that did nothing else is left out (`isQuietRoutineRun`). What
 * you send stays at the foot of the pane, the answer beneath it. Scrolled to
 * the top, the history older than the chat's window is read a page at a time
 * and laid above, your place kept (`useOlderOnScrollUp`).
 * In a pane with a margin to spare, your messages stand there as marks to
 * jump by (`BotChatNavigator`).
 * An effect the bot plays (`play_effect`, or a sequence with `play_effects`)
 * runs over the screen as it lands, one at a time (`useChatEffects`).
 */
export function BotTranscript({
  botId,
  hello,
}: {
  botId: string;
  /** What greets an empty chat (`BotHello`, or `BotHelloLine` under the bot's face), made by the chat that knows the bot. */
  hello: ReactNode;
}) {
  const { t } = useTranslation();
  const {
    data: conversation,
    error,
    dataUpdatedAt,
    isFetching,
  } = useSuspenseBotConversation(botId);
  const live = useBotLive(botId);
  const describeCommand = useCommandDescription(
    botId,
    conversation.messages.some(
      (message) => message.role === 'user' && leadingCommand(message.content) !== null,
    ),
  );
  const react = useReactToBotMessage();
  const navigate = useNavigate();
  const toolCallsShown = useToolCallsShownInChat();
  useChatEffects(botId, conversation.messages, { at: dataUpdatedAt, fetching: isFetching });
  const all = chatTurns(conversation);
  const retry = useRetryLast(botId, all);
  const blocks = visibleTurns(all, toolCallsShown);
  // The approved calls still running, each held under the turn its yes opened.
  const working = new Map(
    [...runningApprovedCalls(conversation.messages)].map(([turnId, call]) => [
      turnId,
      <ApprovedCallLive key={turnId} call={call} />,
    ]),
  );
  const current = conversation.activeTurn?.id;
  // A turn queued under the one the bot is on (an event that came in while it
  // ran) would leave that turn's live line above it: the line goes to the foot.
  const currentBlock = blocks.find((block) => block.turnId === current);
  const lineBelow = currentBlock && currentBlock !== blocks.at(-1) ? currentBlock : undefined;
  const older = new Set(
    conversation.messages.slice(0, conversation.windowStart).map((message) => message.id),
  );
  const sentId = newestSentId(blocks, older);
  const {
    top,
    loading,
    error: olderError,
  } = useOlderOnScrollUp(botId, conversation.hasOlder, conversation.messages[0]?.id);

  return (
    <>
      <BotChatNavigator blocks={blocks} />
      <ErrorAlert error={error} fallback={t('bots.chat.loadFailed')} className="mb-4" />
      {greets(blocks, conversation.hasOlder) ? (
        hello
      ) : (
        <>
          {conversation.hasOlder ? <div ref={top} aria-hidden /> : null}
          {/* The newest send it counts, for following the chat down to its answer. */}
          <ChatTranscript data-newest-sent={sentId}>
            {loading ? (
              <ChatMarker icon={<LoaderCircle aria-hidden className="motion-safe:animate-spin" />}>
                {t('bots.chat.loadingOlder')}
              </ChatMarker>
            ) : null}
            <ErrorAlert error={olderError} fallback={t('bots.chat.olderFailed')} />
            {blocks.map((block, index) => {
              const markers = markersBefore(blocks, index, toolCallsShown);
              return (
                <Fragment key={block.key}>
                  <BotTurnMarkers day={markers.day} model={markers.model} />
                  {block.turnId === null ? (
                    block.asked.map((message) => (
                      <BotEventLine
                        key={message.id}
                        message={message}
                        action={
                          <Button
                            variant="ghost"
                            size="xs"
                            render={<Link to="/bots/$botId/settings/routines" params={{ botId }} />}
                          >
                            {t('bots.chat.event.openRoutines')}
                          </Button>
                        }
                      />
                    ))
                  ) : (
                    <BotTurn
                      homeHostLink={
                        <Link to="/bots/$botId/settings/home-host" params={{ botId }} />
                      }
                      block={block}
                      live={live.text[block.turnId]}
                      current={block.turnId === current && block !== lineBelow}
                      working={working.get(block.turnId)}
                      waitingOn={live.retrying[block.turnId]}
                      subagents={live.subagents}
                      images={(attachments) => (
                        <BotMessageImages botId={botId} attachments={attachments} />
                      )}
                      onRetry={retry.retryOf(block.turnId)}
                      retrying={retry.pending}
                      onReact={(messageId, emoji) => react.mutate({ id: botId, messageId, emoji })}
                      onOpenProviders={() => navigate({ to: '/settings/model-providers' })}
                      describeCommand={describeCommand}
                    />
                  )}
                </Fragment>
              );
            })}
            {lineBelow?.turnId ? (
              <BotTurnLiveLine
                block={lineBelow}
                live={live.text[lineBelow.turnId]}
                working={working.get(lineBelow.turnId)}
                waitingOn={live.retrying[lineBelow.turnId]}
                subagents={live.subagents}
              />
            ) : null}
            {live.resolved.map((event) => (
              <ApprovalEventLine key={event.approvalId} event={event} />
            ))}
            <ErrorAlert error={react.error} fallback={t('common.chat.emoji.reactFailed')} />
            <ErrorAlert
              error={retry.error}
              fallback={t('bots.chat.sendFailed')}
              onDismiss={retry.reset}
            />
          </ChatTranscript>
        </>
      )}
    </>
  );
}
