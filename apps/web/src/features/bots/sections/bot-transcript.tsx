import {
  Button,
  ChatMarker,
  ChatTranscript,
  TranscriptDivider,
} from '@oppenheimer/design-system-web';
import { Cpu, LoaderCircle } from '@oppenheimer/design-system-web/icons';
import {
  useBot,
  useBotLive,
  useReactToBotMessage,
  useSendBotMessage,
  useSuspenseBotConversation,
} from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { botModelOf } from '@oppenheimer/shared/schemas/bot';
import { Link, useNavigate } from '@tanstack/react-router';
import { Fragment, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ApprovalEventLine } from '@/features/bots/components/approval-event-line';
import { ApprovedCallLive } from '@/features/bots/components/approved-call-live';
import { BotEventLine } from '@/features/bots/components/bot-event-line';
import { BotTurn } from '@/features/bots/components/bot-turn';
import { BotTurnLiveLine } from '@/features/bots/components/bot-turn-live-line';
import { useChatEffects } from '@/features/bots/hooks/use-chat-effects';
import { useCommandDescription } from '@/features/bots/hooks/use-command-description';
import { useOlderOnScrollUp } from '@/features/bots/hooks/use-older-on-scroll-up';
import { useSentGlide } from '@/features/bots/hooks/use-sent-glide';
import { useToolCallsShownInChat } from '@/features/bots/hooks/use-tool-calls-shown';
import { runningApprovedCalls } from '@/features/bots/lib/approval-event';
import {
  chatTurns,
  greets,
  markersBefore,
  newestSentId,
  newestTurn,
  retryContent,
  visibleTurns,
} from '@/features/bots/lib/chat-turns';
import { leadingCommand } from '@/features/bots/lib/slash-menu';
import { BotMessageImages } from '@/features/bots/sections/bot-message-images';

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
 * you send glides to the top of the pane, the answer beneath it. Scrolled to
 * the top, the history older than the chat's window is read a page at a time
 * and laid above, your place kept (`useOlderOnScrollUp`).
 * An effect the bot plays (`play_effect`, or a sequence with `play_effects`)
 * runs over the screen as it lands, one at a time (`useChatEffects`).
 */
export function BotTranscript({
  botId,
  hello,
}: {
  botId: string;
  /** What greets an empty chat (`BotHello`), made by the chat that knows the bot's face. */
  hello: ReactNode;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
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
  const retry = useSendBotMessage();
  const react = useReactToBotMessage();
  const reactionStyle = useBot(botId).data?.reactionStyle;
  const navigate = useNavigate();
  const toolCallsShown = useToolCallsShownInChat();
  useChatEffects(botId, conversation.messages, { at: dataUpdatedAt, fetching: isFetching });
  const all = chatTurns(conversation);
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
  // Retry follows the newest turn, drawn or not: a run hidden after your turn takes it away.
  const again = retryContent(all);
  const newest = newestTurn(all)?.turnId;
  const older = new Set(
    conversation.messages.slice(0, conversation.windowStart).map((message) => message.id),
  );
  const sentId = newestSentId(blocks, older);
  useSentGlide(sentId);
  const {
    top,
    loading,
    error: olderError,
  } = useOlderOnScrollUp(botId, conversation.hasOlder, conversation.messages[0]?.id);
  const day = dateFormatter(locale, { dateStyle: 'medium' });

  return (
    <>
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
                  {markers.day ? (
                    <TranscriptDivider>{day.format(markers.day)}</TranscriptDivider>
                  ) : null}
                  {markers.model ? (
                    <ChatMarker icon={<Cpu aria-hidden />}>
                      <Trans
                        i18nKey="bots.chat.switchedModel"
                        values={{
                          model:
                            botModelOf(markers.model.provider, markers.model.model)?.label ??
                            markers.model.model,
                        }}
                        components={{ model: <strong /> }}
                      />
                    </ChatMarker>
                  ) : null}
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
                      block={block}
                      live={live.text[block.turnId]}
                      current={block.turnId === current && block !== lineBelow}
                      working={working.get(block.turnId)}
                      waitingOn={live.retrying[block.turnId]}
                      subagents={live.subagents}
                      images={(attachments) => (
                        <BotMessageImages botId={botId} attachments={attachments} />
                      )}
                      onRetry={
                        again !== null && block.turnId === newest
                          ? () => retry.mutate({ id: botId, content: again })
                          : undefined
                      }
                      retrying={retry.isPending}
                      onReact={(messageId, emoji) => react.mutate({ id: botId, messageId, emoji })}
                      onOpenProviders={() => navigate({ to: '/settings/model-providers' })}
                      describeCommand={describeCommand}
                      reactionStyle={reactionStyle}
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
              onDismiss={() => retry.reset()}
            />
          </ChatTranscript>
        </>
      )}
    </>
  );
}
