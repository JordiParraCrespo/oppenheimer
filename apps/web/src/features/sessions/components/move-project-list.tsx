import { SearchList, type SearchListOption } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The project search a move lands in, from a row's menu, the selection bar and
 * the selection's menu: every project, the current one ticked and not a
 * target (`moveProjectOptions`), searched by name. The caller closes its own
 * menu in `onPick`.
 */
export function MoveProjectList({
  options,
  value,
  onPick,
  size,
}: {
  options: SearchListOption[];
  /** The project the moving sessions share, or null. */
  value: string | null;
  onPick: (projectId: string) => void;
  size?: 'sm' | 'md';
}) {
  const { t } = useTranslation();
  return (
    <SearchList
      size={size}
      className="-mx-1 -mb-1"
      aria-label={t('sessions.sidebar.moveTitle')}
      options={options}
      value={value}
      onPick={(option) => onPick(option.value)}
      searchPlaceholder={t('common.search.projects')}
      emptyText={(query) => t('common.search.noMatch', { query })}
    />
  );
}
