import { IconButton, TaskSelectionBar } from '@oppenheimer/design-system-web';
import { Trash2, X } from '@oppenheimer/design-system-web/icons';
import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteTasksDialog } from '../../../dialogs/delete-tasks';
import type { useBulkMove } from './hooks/use-bulk-move';
import type { useCardSelection } from './hooks/use-card-selection';
import { movesToColumn } from './lib/card-selection';
import { MoveTasksMenu } from './move-tasks-menu';

/**
 * The picked cards' bar, floating at the foot of the page while any is
 * picked: Move to (a column, at its foot), Delete (asked first) and the way
 * out. The tasks Delete asks about are held from the press, so the dialog
 * stays while the selection under it changes.
 */
export function BoardSelection({
  selection,
  bulk,
  byId,
}: {
  selection: ReturnType<typeof useCardSelection>;
  bulk: ReturnType<typeof useBulkMove>;
  byId: ReadonlyMap<string, TaskEntity>;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState<TaskEntity[] | null>(null);
  return (
    <>
      {selection.selecting ? (
        <TaskSelectionBar
          aria-label={t('tasks.selection.label')}
          count={t('tasks.selection.count', { count: selection.picked.length })}
        >
          <MoveTasksMenu
            disabled={bulk.moving}
            onPick={(status) => bulk.run(movesToColumn(selection.picked, status))}
          />
          <IconButton
            size="sm"
            variant="quiet"
            aria-label={t('tasks.selection.delete')}
            title={t('tasks.selection.delete')}
            onClick={() => setDeleting(selection.picked.flatMap((id) => byId.get(id) ?? []))}
          >
            <Trash2 />
          </IconButton>
          <IconButton
            size="sm"
            variant="quiet"
            aria-label={t('tasks.selection.clear')}
            title={t('tasks.selection.clear')}
            onClick={selection.clear}
          >
            <X />
          </IconButton>
        </TaskSelectionBar>
      ) : null}
      {deleting ? (
        <DeleteTasksDialog
          tasks={deleting}
          onLeft={selection.keep}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </>
  );
}
