import { EmptyState } from '@oppenheimer/design-system-web';
import { CheckCheck, SearchX } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/** The list with no row: nothing matches the filter or the words, or nothing waits at all. */
export function InboxListEmpty({ noneMatching }: { noneMatching: boolean }) {
  const { t } = useTranslation();
  return (
    <EmptyState className="px-4 py-14">
      <EmptyState.Header>
        <EmptyState.Media
          variant="icon"
          className={noneMatching ? undefined : 'bg-success-surface text-success'}
        >
          {noneMatching ? <SearchX /> : <CheckCheck />}
        </EmptyState.Media>
        <EmptyState.Title className="text-operate">
          {t(noneMatching ? 'inbox.list.noneMatchingTitle' : 'inbox.list.emptyTitle')}
        </EmptyState.Title>
        <EmptyState.Description>
          {t(noneMatching ? 'inbox.list.noneMatching' : 'inbox.list.empty')}
        </EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}
