import { ActivityFeed, EmptyState, IconButton, useNow } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import { wakeActivityOf } from '@oppenheimer/frontend-consumer';
import { useBotConversation } from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { focusOnMount } from '../../../../lib/focus-on-mount';
import { shortWhen } from './lib/short-when';
import { WakeActivityRow } from './wake-activity-row';

/**
 * Everything that reached the bot under the hood, newest first, in a pane
 * beside its chat: what it was, when, what came of it (waiting for you to
 * finish, told you, nothing new, failed), and Open session for a session.
 * It reads the chat's own conversation, so it holds what the chat has read;
 * older activity comes as the reader scrolls the chat up.
 */
export function BotActivityFeed({
  botId,
  sidebarToggle,
  onClose,
}: {
  botId: string;
  sidebarToggle?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const conversation = useBotConversation(botId);
  const items = conversation ? wakeActivityOf(conversation) : [];
  const now = useNow(60_000);
  const today = dateFormatter(locale, { hour: 'numeric', minute: '2-digit' });
  const other = dateFormatter(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <section
      aria-label={t('bots.chat.panel.feed.title')}
      className="flex min-h-0 min-w-0 flex-1 flex-col border-border-subtle border-l"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-border-subtle border-b px-4">
        {sidebarToggle}
        <h2 className="m-0 flex-1 text-body font-medium text-fg">
          {t('bots.chat.panel.feed.title')}
        </h2>
        <IconButton
          size="sm"
          variant="quiet"
          aria-label={t('bots.chat.panel.feed.close')}
          title={t('bots.chat.panel.feed.close')}
          onClick={onClose}
          // The feed opens from a row that is hidden with it: the focus moves here.
          ref={focusOnMount}
        >
          <X />
        </IconButton>
      </header>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
        {items.length > 0 ? (
          <>
            <ActivityFeed>
              {items.map((item) => (
                <WakeActivityRow
                  key={item.message.id}
                  item={item}
                  time={shortWhen(item.message.createdAt, now, today, other)}
                />
              ))}
            </ActivityFeed>
            <p className="m-0 px-4 py-3 text-[12px] text-fg-subtle">
              {t('bots.chat.panel.feed.olderNote')}
            </p>
          </>
        ) : (
          <EmptyState compact>
            <EmptyState.Header>
              <EmptyState.Description>{t('bots.chat.panel.feed.empty')}</EmptyState.Description>
            </EmptyState.Header>
          </EmptyState>
        )}
      </div>
    </section>
  );
}
