import { Button, EmptyState } from '@oppenheimer/design-system-web';
import { Repeat } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotRoutines } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, LoadMore } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BotRoutineRow } from './bot-routine-row/bot-routine-row';

/**
 * A bot's routines as cards, oldest first; each card owns its switch, Run
 * now, Edit and Delete. With none, the page says what a routine is and
 * where one is made: the chat. It opens on the API's first page; Load more
 * reads the next under it, and a page that fails says so there, with Try
 * again, and keeps the cards already read.
 */
export function BotRoutines({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const routines = useSuspenseBotRoutines(botId);
  const { rows, error } = routines;

  return (
    <section className="flex flex-col gap-3">
      <ErrorAlert error={error} fallback={t('bots.settings.routines.loadFailed')} />
      {rows.length === 0 ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <Repeat />
            </EmptyState.Media>
            <EmptyState.Description>{t('bots.settings.routines.empty')}</EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>
            <Button
              variant="secondary"
              size="sm"
              render={<Link to="/bots/$botId" params={{ botId }} />}
            >
              {t('bots.settings.routines.askInChat')}
            </Button>
          </EmptyState.Content>
        </EmptyState>
      ) : (
        rows.map((routine) => <BotRoutineRow key={routine.id} botId={botId} routine={routine} />)
      )}
      <LoadMore
        list={routines}
        label={t('bots.settings.routines.loadMore')}
        pendingLabel={t('bots.settings.routines.loadingMore')}
        failedFallback={t('bots.settings.routines.moreFailed')}
      />
    </section>
  );
}
