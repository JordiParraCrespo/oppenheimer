import { Button, TaskColumnDivider, TaskColumnLoadMore } from '@oppenheimer/design-system-web';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { BoardColumn } from './hooks/use-board-cards';

/**
 * After a column's last card, while it has more: Load more, or that the last
 * page failed, with Try again; then the hairline over Add task.
 */
export function ColumnMore({ column }: { column: BoardColumn }) {
  const { t } = useTranslation();
  if (column.moreError) {
    return (
      <>
        <ErrorAlert
          error={column.moreError}
          fallback={t('tasks.board.moreFailed')}
          action={
            <Button size="sm" variant="outline" onClick={column.showMore}>
              {t('common.retry')}
            </Button>
          }
        />
        <TaskColumnDivider />
      </>
    );
  }
  if (!column.hasMore) return null;
  return (
    <>
      <TaskColumnLoadMore
        pending={column.loadingMore}
        pendingLabel={t('tasks.board.loadingMore')}
        onClick={column.showMore}
      >
        {t('tasks.board.loadMore')}
      </TaskColumnLoadMore>
      <TaskColumnDivider />
    </>
  );
}
