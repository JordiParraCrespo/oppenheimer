import { Button, SettingsGroup, SettingsListRow } from '@oppenheimer/design-system-web';
import { useSuspensePersonFacts } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { KeptFactRow } from './kept-fact-row';

/**
 * The facts about the person that any of their bots learned, newest first,
 * each a row that changes it on the bot that keeps it; the heading counts
 * them all. Nothing is added here: what the person wants every bot to know
 * goes in About you. It opens on the API's first page; Load older facts reads
 * the next one under it, and a page that fails says so there, with Try
 * again, and keeps the rows already read.
 */
export function PersonFacts() {
  const { t } = useTranslation();
  const { facts, total, hasMore, loadMore, loadingMore, moreError, error } =
    useSuspensePersonFacts();

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1 px-1">
        <h2 className="eyebrow m-0">{t('settings.memory.learnedTitle', { count: total })}</h2>
        <p className="m-0 text-sm text-fg-subtle">{t('settings.memory.learnedHint')}</p>
      </div>
      <ErrorAlert error={error} fallback={t('settings.memory.loadFailed')} />
      <SettingsGroup>
        {facts.length === 0 ? (
          <SettingsListRow muted>{t('settings.memory.learnedEmpty')}</SettingsListRow>
        ) : (
          facts.map((fact) => <KeptFactRow key={fact.id} fact={fact} />)
        )}
      </SettingsGroup>
      {moreError ? (
        <ErrorAlert
          error={moreError}
          fallback={t('settings.memory.olderFailed')}
          action={
            <Button size="sm" variant="outline" onClick={loadMore}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : hasMore ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          pending={loadingMore}
          pendingLabel={t('settings.memory.loadingOlder')}
          onClick={loadMore}
        >
          {t('settings.memory.loadOlder')}
        </Button>
      ) : null}
    </section>
  );
}
