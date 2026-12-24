import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import {
  useCreateMilestone,
  useDeleteMilestone,
  useMilestone,
  useProject,
  useProjects,
  useUpdateMilestone,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import {
  ConfirmDialog,
  changedFields,
  ErrorAlert,
  LoadingStatus,
  notifySuccess,
} from '@oppenheimer/frontend-web';
import type { CreateMilestoneDto } from '@oppenheimer/shared/schemas/task';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MilestoneForm, type MilestoneFormValues } from '../forms/milestone-form';
import { useProjectFieldSearch } from '../hooks/use-project-field-search';
import { useToday } from '../hooks/use-today';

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
  // Read by id: the milestone edited may be past any page a list holds.
  const milestoneRead = useMilestone(milestoneId);
  const milestone = milestoneRead.data;
  const nameOf = (row: { id: string; name: string; isUnassigned: boolean }) => ({
    id: row.id,
    name: row.isUnassigned ? t('tasks.sidebar.unassigned') : row.name,
  });
  const { data: walked } = useProjects({ select: (rows) => rows.map(nameOf) });
  // The project the field starts on, read by id so it is named past the walk of every project.
  const startsOn = milestone?.projectId ?? projectId;
  const pickedRead = useProject(startsOn);
  const picked = pickedRead.data;
  // The form waits for both: drawn without the milestone it would be a New milestone, and without
  // a project past the walk the field would say Choose project over the id it saves. Once drawn it
  // stays: waiting again, for a project it was moved to meanwhile, would take away what was typed.
  // A read that fails then is said above it.
  const [drawn, setDrawn] = useState(false);
  const needsPicked =
    startsOn !== undefined &&
    walked !== undefined &&
    !walked.some((row) => row.id === startsOn) &&
    picked === undefined;
  const needsMilestone = milestoneId !== undefined && milestone === undefined;
  const waiting =
    !drawn &&
    ((needsMilestone && milestoneRead.isPending) || (needsPicked && pickedRead.isPending));
  const failedRead =
    needsMilestone && milestoneRead.isError
      ? milestoneRead
      : needsPicked && pickedRead.isError
        ? pickedRead
        : undefined;
  if (!drawn && !waiting && !failedRead) setDrawn(true);
  const projects =
    picked && walked && !walked.some((row) => row.id === picked.id)
      ? [...walked, nameOf(picked)]
      : walked;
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
            {waiting ? <LoadingStatus /> : null}
            {failedRead ? (
              <ErrorAlert
                error={failedRead.error}
                fallback={t('tasks.milestone.loadFailed')}
                action={
                  <Button variant="ghost" size="sm" onClick={() => void failedRead.refetch()}>
                    {t('common.retry')}
                  </Button>
                }
              />
            ) : null}
            {drawn ? (
              <MilestoneForm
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
            ) : null}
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
