import { Button } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { ErrorAlert } from './error-alert';

/**
 * The foot of a list read a page at a time: Load more while there is a page
 * not read yet, pending while it reads, and, when it failed, the failure with
 * Try again in its place. The rows above stay either way.
 */
export function LoadMore({
  list,
  label,
  pendingLabel,
  failedFallback,
  className,
}: {
  list: {
    hasMore: boolean;
    loadMore: () => void;
    loadingMore: boolean;
    moreError: Error | null;
  };
  /** The button: "Load more", or what it reads ("Load older facts"). */
  label: string;
  pendingLabel: string;
  /** The screen's sentence for a failure with no known code. */
  failedFallback: string;
  className?: string;
}) {
  const { t } = useTranslation();
  if (list.moreError) {
    return (
      <ErrorAlert
        error={list.moreError}
        fallback={failedFallback}
        className={className}
        action={
          <Button size="sm" variant="outline" pending={list.loadingMore} onClick={list.loadMore}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (!list.hasMore) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className ?? 'self-start'}
      pending={list.loadingMore}
      pendingLabel={pendingLabel}
      onClick={list.loadMore}
    >
      {label}
    </Button>
  );
}
