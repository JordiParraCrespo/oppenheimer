import { Button, FieldSelect } from '@oppenheimer/design-system-web';
import { type Control, useController, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { TaskFormInput } from '../../lib/task-form';

interface FieldMilestone {
  id: string;
  name: string;
  projectId: string;
}

/** The API's answer to what is typed in the milestone field, and how to ask it again. */
export interface MilestoneFieldSearch {
  /** The first milestones that match the settled search, in the project picked above. */
  milestones: readonly FieldMilestone[];
  onQueryChange: (query: string) => void;
  loading: boolean;
  /** How many match past the ones offered. */
  more: number;
  failed: boolean;
  retry: () => void;
  /** The project picked above changed: the search narrows to it. */
  onProjectChange: (projectId: string) => void;
}

/** The None option's value: a select's values are strings. */
const NONE = '';

/**
 * The milestone row: the milestones of the project picked above it. It
 * watches the project itself, so a project pick redraws this row and not the
 * form. With `search`, the API searches the project's milestones: the options
 * are None, the pick (named from `milestones`, or from the row it was picked
 * from), then the answer to what is typed, with how many more match and a
 * read that failed said with Try again.
 */
export function TaskMilestoneRow({
  control,
  milestones,
  search,
  picked,
  onPicked,
}: {
  control: Control<TaskFormInput>;
  milestones: readonly FieldMilestone[];
  search?: MilestoneFieldSearch;
  /** The milestone picked from the search, so it is named once the search moves on. */
  picked: FieldMilestone | null;
  onPicked: (milestone: FieldMilestone | null) => void;
}) {
  const { t } = useTranslation();
  const projectId = useWatch({ control, name: 'projectId' });
  const { field } = useController({ control, name: 'milestoneId' });
  const value = field.value ?? null;
  const current =
    [...milestones, ...(picked ? [picked] : [])].find((milestone) => milestone.id === value) ??
    null;
  const offered = (search ? [...(current ? [current] : []), ...search.milestones] : milestones)
    .filter((milestone) => milestone.projectId === projectId)
    .filter(
      (milestone, index, all) => all.findIndex((other) => other.id === milestone.id) === index,
    );
  const options = [
    { value: NONE, label: t('tasks.dialog.none') },
    ...offered.map((milestone) => ({ value: milestone.id, label: milestone.name })),
  ];
  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-3">
      <span className="flex h-(--control-h-md) items-center text-sm text-fg-muted">
        {t('tasks.dialog.milestone')}
      </span>
      <FieldSelect
        aria-label={t('tasks.dialog.milestone')}
        placeholder={t('tasks.dialog.none')}
        searchPlaceholder={t('common.search.milestones')}
        emptyText={(query) => t('common.search.noMatch', { query })}
        value={value ?? NONE}
        options={options}
        onValueChange={(next) => {
          const milestone = offered.find((row) => row.id === next) ?? null;
          onPicked(milestone);
          field.onChange(milestone ? milestone.id : null);
        }}
        search={
          search
            ? {
                onQueryChange: search.onQueryChange,
                loading: search.loading,
                loadingText: t('common.milestonePicker.loading'),
                more:
                  search.more > 0
                    ? t('common.milestonePicker.more', { count: search.more })
                    : undefined,
              }
            : undefined
        }
        failed={
          search?.failed ? (
            <>
              {t('common.milestonePicker.failed')}
              <Button size="sm" variant="outline" onClick={search.retry}>
                {t('common.retry')}
              </Button>
            </>
          ) : undefined
        }
      />
    </div>
  );
}
