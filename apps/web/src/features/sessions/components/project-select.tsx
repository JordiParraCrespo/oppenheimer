import {
  ChipSelect,
  type ChipSelectOption,
  type ChipSelectTriggerVariant,
} from '@oppenheimer/design-system-web';
import { Folder } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The project chip of New session: the body of work the session belongs to,
 * over the composer because picking it prefills the rest.
 *
 * Props in, choice out — the list is read by the section above, which
 * searches the API with what is typed (`search`). What this file owns is the chip's copy and its foot row, **New project…**, which
 * opens the dialog the section holds: the chip only says "open it", and where
 * the project it makes lands — the draft — is the section's.
 */
export function ProjectSelect({
  projects,
  value,
  onValueChange,
  onNewProject,
  loading,
  failure,
  search,
  searching,
  disabled,
  invalid,
  variant,
}: {
  projects: ChipSelectOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  onNewProject: () => void;
  loading?: boolean;
  /** Why the list failed to load, and the way to try again, under its rows. */
  failure?: ReactNode;
  /** The API searches: the typed text goes here, and `more` says what the answer left out. */
  search?: { onQueryChange: (query: string) => void; more?: ReactNode };
  /** Something is typed, so no rows means no match rather than no project yet. */
  searching?: boolean;
  disabled?: boolean;
  /** Send was pressed with no project picked. */
  invalid?: boolean;
  variant?: ChipSelectTriggerVariant;
}) {
  const { t } = useTranslation();

  return (
    <ChipSelect
      value={value ?? ''}
      onValueChange={onValueChange}
      options={projects}
      icon={<Folder />}
      loading={loading}
      loadingText={t('sessions.new.project.loading')}
      disabled={disabled}
      invalid={invalid}
      variant={variant}
      // A long name truncates rather than push out what sits beside the chip.
      className="min-w-0 shrink"
      aria-label={t('sessions.new.project.label')}
      placeholder={t('sessions.new.project.placeholder')}
      searchPlaceholder={t('sessions.new.project.search')}
      emptyText={t(searching ? 'sessions.new.project.empty' : 'sessions.new.project.none')}
      onQueryChange={search?.onQueryChange}
      more={search?.more}
      failed={failure}
      action={{ label: t('sessions.new.project.add'), onSelect: onNewProject }}
    />
  );
}
