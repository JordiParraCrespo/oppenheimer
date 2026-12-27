import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import {
  useCreateMilestone,
  useDeleteMilestone,
  useUpdateMilestone,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { ConfirmDialog, changedFields, notifySuccess } from '@oppenheimer/frontend-web';
import type { CreateMilestoneDto } from '@oppenheimer/shared/schemas/task';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProjectFieldSearch } from '../../hooks/use-project-field-search';
import { useToday } from '../../hooks/use-today';
import { useMilestoneReads } from './hooks/use-milestone-reads';
import { MilestoneBody } from './milestone-body';
import type { MilestoneFormValues } from './milestone-form';

/**
 * New milestone and Edit milestone, which sends only the fields it
 * changed. Moving a milestone to another project moves its tasks with it;
 * deleting one keeps its tasks and clears their milestone, which the
 * confirmation says.
 */
export function MilestoneDialog({
  milestoneId,
  projectId,
  onClose,
  onDeleted,
}: {
  milestoneId?: string;
  /** The project the board is filtered to: a new milestone's default. */
  projectId?: string;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const today = useToday();
  const { milestone, projects, ...gate } = useMilestoneReads(milestoneId, projectId);
  const projectSearch = useProjectFieldSearch();
  const [deleting, setDeleting] = useState(false);
  const create = useCreateMilestone({
    onSuccess: () => {
      notifySuccess('milestoneAdded');
      onClose();
    },
  });
  const update = useUpdateMilestone({ onSuccess: onClose });
  const remove = useDeleteMilestone({ onSuccess: (_data, id) => onDeleted(id) });
  const failure = create.error ?? update.error;
  const values: MilestoneFormValues = milestone
    ? {
        name: milestone.name,
        projectId: milestone.projectId,
        startDate: milestone.startDate,
        targetDate: milestone.targetDate,
      }
    : {
        name: '',
        projectId: projectId ?? projects?.[0]?.id ?? '',
        startDate: null,
        targetDate: null,
      };
  const save = (input: CreateMilestoneDto) => {
    if (!milestone) {
      create.mutate(input);
      return;
    }
    const changes = changedFields<MilestoneFormValues>(values, input);
    if (Object.keys(changes).length === 0) onClose();
    else update.mutate({ id: milestone.id, input: changes });
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="form" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>
            {t(milestone ? 'tasks.milestone.editTitle' : 'tasks.milestone.newTitle')}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4 pb-6">
            <MilestoneBody
              {...gate}
              values={values}
              projects={projects ?? []}
              projectSearch={projectSearch}
              today={today}
              pending={create.isPending || update.isPending}
              error={failure ? resolveError(failure, t('tasks.milestone.saveFailed')) : null}
              submitLabel={t(milestone ? 'tasks.dialog.save' : 'tasks.milestone.add')}
              onSubmit={save}
              onCancel={onClose}
              onDelete={milestone ? () => setDeleting(true) : undefined}
            />
          </div>
        </DialogBody>
      </DialogContent>
      {deleting && milestone ? (
        <ConfirmDialog
          title={t('tasks.milestone.deleteTitle', { name: milestone.name })}
          description={t('tasks.milestone.deleteDescription')}
          confirmLabel={t('tasks.milestone.delete')}
          pendingLabel={t('tasks.milestone.deleting')}
          pending={remove.isPending}
          error={remove.error}
          errorFallback={t('tasks.milestone.deleteFailed')}
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.mutate(milestone.id)}
        />
      ) : null}
    </Dialog>
  );
}
