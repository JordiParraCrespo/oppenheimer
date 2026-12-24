import {
  Button,
  Field,
  FieldError,
  FieldLabel,
  Input,
  TaskPriorityIcon,
  Textarea,
} from '@oppenheimer/design-system-web';
import {
  DictationField,
  dictateIntoField,
  ErrorAlert,
  type ResolvedErrorMessage,
  useLiveValues,
  useZodResolver,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import { createTaskSchema, TASK_PRIORITIES, TASK_STATUSES } from '@oppenheimer/shared/schemas/task';
import { type ReactNode, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ChoiceRow } from '../components/choice-row';
import { type ProjectFieldSearch, ProjectSelectRow } from '../components/project-select-row';
import type { TaskFormInput, TaskFormOutput, TaskFormValues } from '../lib/task-form';
import { TaskDueRow } from './task-due-row';
import { TaskFocusRow } from './task-focus-row';
import { type MilestoneFieldSearch, TaskMilestoneRow } from './task-milestone-row';

/** A time is of its day, and a milestone of its project. */
const TOGETHER = [
  ['dueDate', 'dueTime'],
  ['projectId', 'milestoneId'],
] as const;

/**
 * The task dialog's form: the title and notes as the design system's labelled fields, then the rows
 * — Status, Priority, Project, Milestone, the sessions (the dialog's, passed in), To do (the day it is on To
 * do from), Due — and the footer. Enter in the title saves. The notes can be dictated. A refetch
 * updates the fields nobody edited and keeps what was typed.
 */
export function TaskForm({
  values,
  projects,
  projectSearch,
  milestones,
  milestoneSearch,
  today,
  sessions,
  voice,
  pending,
  error,
  submitLabel,
  onSubmit,
  onCancel,
  onDelete,
  offTodo,
}: {
  values: TaskFormValues;
  projects: readonly { id: string; name: string }[];
  /** The Project field searches the API with what is typed; `projects` names the pick. */
  projectSearch?: ProjectFieldSearch;
  milestones: readonly { id: string; name: string; projectId: string }[];
  /** The Milestone field searches the API with what is typed; `milestones` names the pick. */
  milestoneSearch?: MilestoneFieldSearch;
  today: string;
  /** The Sessions row, for a task that exists. */
  sessions: ReactNode;
  voice: VoiceInput;
  pending: boolean;
  error: ResolvedErrorMessage | null;
  submitLabel: string;
  onSubmit: (values: TaskFormOutput) => void;
  onCancel: () => void;
  onDelete?: () => void;
  /** For a task that exists: the TODO day row's Remove from TODO. */
  offTodo?: { value: boolean; onChange: (off: boolean) => void };
}) {
  const { t } = useTranslation();
  const form = useForm<TaskFormInput, unknown, TaskFormOutput>({
    resolver: useZodResolver(createTaskSchema),
    defaultValues: values,
  });
  useLiveValues(form, values, TOGETHER);
  const { register, control, handleSubmit, setValue, getValues, formState } = form;
  // The milestone picked from the search: named, and kept on a project pick, past `milestones`.
  const [pickedMilestone, setPickedMilestone] = useState<{
    id: string;
    name: string;
    projectId: string;
  } | null>(null);
  const knownMilestones = pickedMilestone ? [...milestones, pickedMilestone] : milestones;

  return (
    <form className="flex flex-col gap-5" onSubmit={handleSubmit(onSubmit)} noValidate>
      <Field data-invalid={Boolean(formState.errors.title)}>
        <FieldLabel htmlFor="task-title">{t('tasks.dialog.titleLabel')}</FieldLabel>
        <Input
          {...register('title')}
          id="task-title"
          placeholder={t('tasks.dialog.titlePlaceholder')}
          aria-invalid={Boolean(formState.errors.title)}
          autoFocus
        />
        <FieldError errors={[formState.errors.title]} />
      </Field>
      <Field>
        <FieldLabel htmlFor="task-notes">{t('tasks.dialog.notesLabel')}</FieldLabel>
        <DictationField voice={voice} onText={dictateIntoField({ getValues, setValue }, 'notes')}>
          <Textarea
            {...register('notes')}
            id="task-notes"
            rows={3}
            placeholder={t('tasks.dialog.notesPlaceholder')}
          />
        </DictationField>
      </Field>
      <div className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <Controller
          control={control}
          name="status"
          render={({ field }) => (
            <ChoiceRow
              label={t('tasks.dialog.status')}
              choices={TASK_STATUSES.map((status) => ({
                value: status,
                label: t(`tasks.columns.${status}`),
              }))}
              value={field.value ?? null}
              onChange={(value) => value && field.onChange(value)}
            />
          )}
        />
        <Controller
          control={control}
          name="priority"
          render={({ field }) => (
            <ChoiceRow
              label={t('tasks.dialog.priority')}
              choices={[null, ...TASK_PRIORITIES].map((priority) => ({
                value: priority,
                label: t(priority ? `tasks.priority.${priority}` : 'tasks.dialog.none'),
                icon: <TaskPriorityIcon priority={priority} />,
              }))}
              value={field.value ?? null}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="projectId"
          render={({ field }) => (
            <ProjectSelectRow
              label={t('tasks.dialog.project')}
              projects={projects}
              search={projectSearch}
              value={field.value ?? null}
              onChange={(value) => {
                field.onChange(value);
                milestoneSearch?.onProjectChange(value);
                // A milestone of another project goes with the change.
                const milestoneId = getValues('milestoneId');
                if (
                  milestoneId &&
                  !knownMilestones.some(
                    (milestone) => milestone.id === milestoneId && milestone.projectId === value,
                  )
                ) {
                  setValue('milestoneId', null, { shouldDirty: true });
                }
              }}
            />
          )}
        />
        <TaskMilestoneRow
          control={control}
          milestones={milestones}
          search={milestoneSearch}
          picked={pickedMilestone}
          onPicked={(milestone) => {
            setPickedMilestone(milestone);
            // The search stays in the project the pick was made in, as the field does.
            const projectId = getValues('projectId');
            if (projectId) milestoneSearch?.onProjectChange(projectId);
          }}
        />
        {sessions}
        <TaskFocusRow control={control} today={today} offTodo={offTodo} />
        <TaskDueRow control={control} today={today} />
      </div>
      <ErrorAlert message={error?.message} correlationId={error?.correlationId} />
      <div className="flex items-center gap-2">
        {onDelete ? (
          <Button type="button" variant="destructive-ghost" onClick={onDelete}>
            {t('tasks.dialog.delete')}
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" pending={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
