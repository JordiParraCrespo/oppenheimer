import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import type { BoardFilter, TaskEntity } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NEW_TASK } from '../../lib/board-search';
import { DeleteTaskDialog } from '../delete-task';
import { TaskEditor } from './task-editor';
import { TaskEditorSkeleton } from './task-editor-skeleton';

/**
 * The dialog `TaskDialog` opens. The editor reads under Suspense; this draws
 * its placeholder and a first failure. Delete closes the form into the
 * confirm, one modal at a time, and keeps it mounted, so Cancel brings back
 * everything typed.
 */
export function OpenTaskDialog({
  open,
  filter,
  onClose,
  onStartSession,
}: {
  /** `NEW_TASK`, or the task's id. */
  open: string;
  filter?: BoardFilter;
  onClose: () => void;
  onStartSession: (taskId: string) => void;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState<TaskEntity | null>(null);

  return (
    <>
      <Dialog open={!deleting} onOpenChange={(next) => !next && onClose()}>
        <DialogContent keepMounted size="lg" closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>
              {t(open === NEW_TASK ? 'tasks.dialog.newTitle' : 'tasks.dialog.editTitle')}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="pb-6">
              <QueryState>
                <QueryState.Pending>
                  <TaskEditorSkeleton existing={open !== NEW_TASK} />
                </QueryState.Pending>
                <QueryState.Error fallback={t('tasks.dialog.loadFailed')} />
                <QueryState.Data>
                  <TaskEditor
                    taskId={open === NEW_TASK ? undefined : open}
                    filter={filter}
                    onClose={onClose}
                    onDelete={setDeleting}
                    onStartSession={onStartSession}
                  />
                </QueryState.Data>
              </QueryState>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
      {deleting ? (
        <DeleteTaskDialog task={deleting} onClose={() => setDeleting(null)} onDeleted={onClose} />
      ) : null}
    </>
  );
}
