import { Button, FieldSelect } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

interface NamedProject {
  id: string;
  name: string;
}

/** The API's answer to what is typed in the field, and how to ask it again. */
export interface ProjectFieldSearch {
  /** The first projects that match the settled search. */
  projects: readonly NamedProject[];
  /** The project last picked from an answer, named once the search has moved on. */
  picked: NamedProject | null;
  /** A project was picked: the search remembers it by its row in the answer. */
  onPicked: (projectId: string) => void;
  onQueryChange: (query: string) => void;
  loading: boolean;
  /** How many match past the ones offered. */
  more: number;
  failed: boolean;
  retry: () => void;
}

/**
 * The Project row of the task and milestone dialogs: the label in the left
 * column, as a `ChoiceRow`'s, and the project as a select with a search, so a
 * workspace with many projects is one field rather than a wall of pills.
 *
 * With `search`, the API searches: the options are the picked project, named
 * from `projects` or the search's remembered pick, then the answer to what is
 * typed, with how many more match under them and a read that failed said with
 * Try again.
 */
export function ProjectSelectRow({
  label,
  projects,
  search,
  value,
  onChange,
}: {
  label: string;
  projects: readonly NamedProject[];
  search?: ProjectFieldSearch;
  value: string | null;
  onChange: (projectId: string) => void;
}) {
  const { t } = useTranslation();
  const picked =
    projects.find((project) => project.id === value) ??
    (search?.picked?.id === value ? search.picked : undefined);
  const options = search
    ? [...(picked ? [picked] : []), ...search.projects].filter(
        (project, index, all) => all.findIndex((other) => other.id === project.id) === index,
      )
    : projects;
  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-3">
      <span className="flex h-(--control-h-md) items-center text-sm text-fg-muted">{label}</span>
      <FieldSelect
        aria-label={label}
        placeholder={t('tasks.dialog.chooseProject')}
        searchPlaceholder={t('common.search.projects')}
        emptyText={(query) => t('common.search.noMatch', { query })}
        value={value}
        options={options.map((project) => ({ value: project.id, label: project.name }))}
        onValueChange={(projectId) => {
          search?.onPicked(projectId);
          onChange(projectId);
        }}
        search={
          search
            ? {
                onQueryChange: search.onQueryChange,
                loading: search.loading,
                loadingText: t('common.projectPicker.loading'),
                more:
                  search.more > 0
                    ? t('common.projectPicker.more', { count: search.more })
                    : undefined,
              }
            : undefined
        }
        failed={
          search?.failed ? (
            <>
              {t('common.projectPicker.failed')}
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
