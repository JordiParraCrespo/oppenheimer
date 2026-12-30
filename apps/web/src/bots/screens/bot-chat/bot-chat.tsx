import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert, PageBar, QueryState } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BotChat } from './bot-chat-pane/bot-chat-pane';
import { BotChatSkeleton } from './bot-chat-skeleton';

/**
 * `/bots/$botId`: one bot's chat, the whole pane. `BotChat` reads the bot;
 * this draws the chat's shape until it can and the failure (a bot that is
 * gone, a request that did not land) if the first read fails. The route
 * draws its own bar (`bar: 'own'`), so each state here keeps the sidebar
 * toggle: over the messages in a corner, or in a bar where the read failed. The pane stands on a session chat's ground
 * (`--chat-ground`, the terminal's), so a bot and a session read as one
 * surface, and its code, tables and inline code take the chat's own wash.
 *
 * With `tabs` (inside Sessions, from the route) every state's bar is the
 * open tabs, the bot's own among them, over all of it.
 */
export function BotChatScreen({
  botId,
  tabs,
  session,
}: {
  botId: string;
  tabs?: ReactNode;
  /** One session beside the chat, from the route: the pane is the sessions module's. */
  session: (sessionId: string, controlsIn: HTMLElement | null) => ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-chat-ground">
      <QueryState>
        <QueryState.Pending>
          <BotChatSkeleton tabs={tabs} />
        </QueryState.Pending>
        <QueryState.Error>
          {(error, retry) => (
            <>
              <PageBar title={tabs ?? null} tone={tabs ? 'chrome' : 'ground'} />
              <ErrorAlert
                error={error}
                fallback={t('bots.chat.loadFailed')}
                className="m-6"
                action={
                  <Button variant="ghost" size="sm" onClick={retry}>
                    {t('common.retry')}
                  </Button>
                }
              />
            </>
          )}
        </QueryState.Error>
        <QueryState.Data>
          <BotChat botId={botId} tabs={tabs} session={session} />
        </QueryState.Data>
      </QueryState>
    </div>
  );
}
