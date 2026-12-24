import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import { type BoardFilter } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { TaskEditorSkeleton } from '../components/task-editor-skeleton';
import { NEW_TASK } from '../lib/board-search';
import { TaskEditor } from '../sections/task-editor';

/**
 * New task and Edit task, open while the screen's address says `?task=`:
 * `new`, or a task's id, which is the link the session header's "Back to
 * task" sends. The board and To do both open it in place, so saving leaves
 * you where you were; `filter` files a new task where the board is
 * narrowed. It owns the three writes; the form takes values and hands them
 * back. The editor reads under Suspense; this draws its placeholder and a
 * first failure.
 */
export function TaskDialog({
  open,
  filter,
  onClose: close,
  onStartSession,
}: {
  open: string | undefined;
  filter?: BoardFilter;
  onClose: () => void;
  onStartSession: (taskId: string) => void;
}) {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent size="lg" closeLabel={t('common.close')}>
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
                  key={open}
                  taskId={open === NEW_TASK ? undefined : open}
                  filter={filter}
                  onClose={close}
                  onStartSession={onStartSession}
                />
              </QueryState.Data>
            </QueryState>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
