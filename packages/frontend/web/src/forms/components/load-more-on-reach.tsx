import { Button, cn } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { useOnReach } from '../hooks/use-on-reach';
import { ErrorAlert } from './error-alert';

/**
 * The foot of a list read a page at a time that reads the next page on its
 * own, once the reader scrolls it into view: no button to press. While the
 * page reads it says so; when it failed, the failure with Try again stands in
 * its place and nothing more is read until the reader asks. The rows above
 * stay either way.
 *
 * A foot still in view after a short page reads the next one too, until the
 * list is read or the foot leaves view.
 */
export function LoadMoreOnReach({
  list,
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
  /** What the foot reads while the next page is on its way. */
  pendingLabel: string;
  /** The screen's sentence for a failure with no known code. */
  failedFallback: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const { loadingMore } = list;
  // Watched again once each page has read, so a foot still in view reads the next.
  const setFoot = useOnReach(() => {
    if (list.hasMore && !list.moreError) list.loadMore();
  }, !loadingMore);

  if (list.moreError) {
    return (
      <ErrorAlert
        error={list.moreError}
        fallback={failedFallback}
        className={className}
        action={
          <Button size="sm" variant="outline" onClick={list.loadMore}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (!list.hasMore) return null;
  return (
    <div
      ref={setFoot}
      role="status"
      aria-busy={loadingMore || undefined}
      className={cn('min-h-6 text-xs text-fg-muted', className)}
    >
      {loadingMore ? pendingLabel : null}
    </div>
  );
}
