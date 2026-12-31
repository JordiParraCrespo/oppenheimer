import { cn } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useBotDocuments, useUpdateBotOptimistically } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BotComposer } from '../bot-composer/bot-composer';
import { BotTranscript } from '../bot-transcript/bot-transcript';
import { BotTranscriptSkeleton } from '../bot-transcript/bot-transcript-skeleton';
import { useClearBotUnreadOnOpen } from '../hooks/use-bot-unread';
import { ToolCallsShownContext } from '../hooks/use-tool-calls-shown';
import { BotApprovalCard } from './bot-approval-card/bot-approval-card';
import { BotChatScroller } from './bot-chat-scroller';
import { BotEngine } from './bot-engine';
import { BotFormCard } from './bot-form-card/bot-form-card';
import { BotHello } from './bot-hello';
import { BotHelloLine } from './bot-hello-line';
import { BotPermissionChip } from './bot-permission-chip';
import { BotQuestionCard } from './bot-question-card';
import { BotUsage } from './bot-usage';
import { BotUsageCard } from './bot-usage-card/bot-usage-card';
import { useKeyedProvider } from './hooks/use-keyed-provider';
import { useReadBotOnOpen } from './hooks/use-read-bot-on-open';

/**
 * A bot's conversation under whatever heads it: the transcript, which follows
 * the latest line while you are there and offers the way back when you scroll
 * up, and the composer, whose chips are how the bot's turns start (its model,
 * effort and approval level), each saved on the bot as it is picked, after
 * the meter of the room the bot has left (`BotUsage`). An empty chat greets
 * quietly (`BotHello`) over the composer's one-row layout. Its own page gives it
 * the bot's face to stand over the messages (`head`), and the greeting is then
 * its line alone; a session's side pane draws it under its tab, with none.
 * `children` lead the transcript: the head's failure to read the bot again.
 *
 * The chips are made here, not in the composer, so the draft the composer
 * owns never re-renders them; and this component owns their save. The save
 * writes the pick into the bot it reads, so a picked value shows at once, a
 * refused one snaps back and says why above the box. A bot left on a provider
 * with no key, while another has one, is moved onto it the same way.
 */
export function BotChatBody({
  bot,
  toolCallsShown,
  dropsOn,
  head,
  children,
}: {
  bot: BotEntity;
  /** Whether the transcript shows each turn's tool calls, the head's choice. */
  toolCallsShown: boolean;
  /**
   * What of the screen is the bot's, for a dropped image, Escape and an
   * approval's keys: the whole `pane` on its own page, its `box` and cards
   * alone beside a session or a file, where the rest is theirs, and under
   * a panel that covers it.
   */
  dropsOn: 'pane' | 'box';
  /** What floats over the top of the messages: the bot's face (`ChatFloatingHead`). */
  head?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const update = useUpdateBotOptimistically();
  useReadBotOnOpen(bot);
  useClearBotUnreadOnOpen(bot.id);
  useKeyedProvider(bot.provider, (next) => update.mutate({ id: bot.id, input: next }));
  // Starts the documents' read beside the conversation's, so a chat with no
  // messages yet greets with its hello as the transcript lands, not a round
  // trip later. Nothing here reads the result, and an empty
  // `notifyOnChangeProps` keeps the read's fetch states from redrawing the chat.
  useBotDocuments(bot.id, { notifyOnChangeProps: [] });

  return (
    <>
      <ToolCallsShownContext value={toolCallsShown}>
        <BotChatScroller head={head}>
          {children}
          <QueryState>
            <QueryState.Pending>
              <div aria-busy>
                <BotTranscriptSkeleton />
              </div>
            </QueryState.Pending>
            <QueryState.Error fallback={t('bots.chat.loadFailed')} />
            <QueryState.Data>
              <BotTranscript
                botId={bot.id}
                hello={head ? <BotHelloLine name={bot.name} /> : <BotHello bot={bot} />}
              />
            </QueryState.Data>
          </QueryState>
          <BotUsageCard botId={bot.id} />
        </BotChatScroller>
      </ToolCallsShownContext>
      {/* The scroller's gutter and measure, so the box's edges are the
          conversation's, on the page and beside a session alike. Where the
          bot's face is over the chat (`head`), a card has less
          room: the face, and a box of a line or two under the card. A long
          draft in the box takes more, and a tall card's top then goes under it. */}
      <div className="@container">
        <div className="px-3 pb-3 @2xl:px-8 @2xl:pb-4">
          <div
            className={cn(
              'mx-auto flex w-full max-w-190 flex-col gap-2',
              head && '[--decision-around:22rem]',
            )}
          >
            <BotApprovalCard
              botId={bot.id}
              name={bot.name}
              keysFrom={dropsOn === 'box' ? 'card' : 'page'}
            />
            <BotQuestionCard botId={bot.id} />
            <BotFormCard botId={bot.id} name={bot.name} />
            <ErrorAlert
              error={update.error}
              fallback={t('bots.chat.saveFailed')}
              onDismiss={() => update.reset()}
            />
            <BotComposer
              key={bot.id}
              dropsOn={dropsOn}
              botId={bot.id}
              name={bot.name}
              provider={bot.provider}
              model={bot.model}
              tools={
                <BotPermissionChip
                  value={bot.permission}
                  onValueChange={(next) =>
                    update.mutate({ id: bot.id, input: { permission: next } })
                  }
                />
              }
              engine={
                <>
                  <BotUsage botId={bot.id} />
                  <BotEngine
                    provider={bot.provider}
                    model={bot.model}
                    effort={bot.effort}
                    onModelChange={(next) => update.mutate({ id: bot.id, input: next })}
                    onEffortChange={(next) =>
                      update.mutate({ id: bot.id, input: { effort: next } })
                    }
                  />
                </>
              }
            />
          </div>
        </div>
      </div>
    </>
  );
}
