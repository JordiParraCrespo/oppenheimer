import { ChipSelectEmpty } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** Why the picker lists no repository: the search failed, is still out, or found none. */
export function WatchRepositoryNone({
  failed,
  pending,
  term,
}: {
  failed: boolean;
  pending: boolean;
  /** What was searched for; empty for nothing. */
  term: string;
}) {
  const { t } = useTranslation();
  if (failed) return <ChipSelectEmpty>{t('pullRequests.watch.searchFailed')}</ChipSelectEmpty>;
  if (pending) return <ChipSelectEmpty live>{t('pullRequests.watch.loading')}</ChipSelectEmpty>;
  return (
    <ChipSelectEmpty live={false}>
      {term ? t('pullRequests.watch.noMatch', { query: term }) : t('pullRequests.watch.none')}
    </ChipSelectEmpty>
  );
}
