import { Button, Field, FieldError, FieldLabel, Input } from '@oppenheimer/design-system-web';
import {
  ErrorAlert,
  KEEP_TYPED,
  type ResolvedErrorMessage,
  useZodResolver,
} from '@oppenheimer/frontend-web';
import { type CreateMilestoneDto, createMilestoneSchema } from '@oppenheimer/shared/schemas/task';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { input } from 'zod';
import { type ProjectFieldSearch, ProjectSelectRow } from '../../components/project-select-row';
import { TaskDateRow } from '../../components/task-date-row';
import { targetQuickDays } from '../../lib/task-form';

export type MilestoneFormValues = input<typeof createMilestoneSchema>;

/**
 * New milestone and Edit milestone: the name, the project (a milestone always has
 * one), and the days it runs: a start with Today, and an end with End of month
 * and In 3 months. Either can be empty; an end before the start is refused. A refetch
 * updates the fields nobody edited and keeps what was typed.
 */
export function MilestoneForm({
  values,
  projects,
  projectSearch,
  today,
  pending,
  error,
  submitLabel,
  onSubmit,
  onCancel,
  onDelete,
}: {
  values: MilestoneFormValues;
  projects: readonly { id: string; name: string }[];
  /** The Project field searches the API with what is typed; `projects` names the pick. */
  projectSearch?: ProjectFieldSearch;
  today: string;
  pending: boolean;
  error: ResolvedErrorMessage | null;
  submitLabel: string;
  onSubmit: (values: CreateMilestoneDto) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const { register, control, handleSubmit, formState } = useForm<
    MilestoneFormValues,
    unknown,
    CreateMilestoneDto
  >({
    resolver: useZodResolver(createMilestoneSchema),
    values,
    resetOptions: KEEP_TYPED,
  });
  const quick = targetQuickDays(today);

  return (
    <form className="flex flex-col gap-5" onSubmit={handleSubmit(onSubmit)} noValidate>
      <Field data-invalid={Boolean(formState.errors.name)}>
        <FieldLabel htmlFor="milestone-name">{t('tasks.milestone.name')}</FieldLabel>
        <Input
          {...register('name')}
          id="milestone-name"
          placeholder={t('tasks.milestone.namePlaceholder')}
          aria-invalid={Boolean(formState.errors.name)}
          autoFocus
        />
        <FieldError errors={[formState.errors.name]} />
      </Field>
      <Controller
        control={control}
        name="projectId"
        render={({ field }) => (
          <ProjectSelectRow
            label={t('tasks.dialog.project')}
            projects={projects}
            search={projectSearch}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      <Controller
        control={control}
        name="startDate"
        render={({ field }) => (
          <TaskDateRow
            label={t('tasks.milestone.start')}
            value={field.value ?? null}
            onValueChange={field.onChange}
            today={today}
            quick={[{ label: t('tasks.dates.today'), value: today }]}
          />
        )}
      />
      <Controller
        control={control}
        name="targetDate"
        render={({ field }) => (
          <TaskDateRow
            label={t('tasks.milestone.target')}
            value={field.value ?? null}
            onValueChange={field.onChange}
            today={today}
            quick={[
              { label: t('tasks.dates.endOfMonth'), value: quick.endOfMonth },
              { label: t('tasks.dates.inThreeMonths'), value: quick.inThreeMonths },
            ]}
            error={formState.errors.targetDate}
          />
        )}
      />
      <ErrorAlert message={error?.message} correlationId={error?.correlationId} />
      <div className="flex items-center gap-2">
        {onDelete ? (
          <Button type="button" variant="destructive-ghost" onClick={onDelete}>
            {t('tasks.milestone.delete')}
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
