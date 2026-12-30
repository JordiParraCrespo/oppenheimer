import { SearchList, type SearchListOption } from '@oppenheimer/design-system-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

/** The API's search behind the list: the typed text goes out, its answer comes back as `options`. */
export type MoveProjectSearch = Pick<
  ComponentProps<typeof SearchList>,
  'onQueryChange' | 'loading' | 'loadingText' | 'more' | 'failed'
>;

/**
 * The project search a move lands in, from a row's menu, the selection bar and
 * the selection's menu: the projects, the current one ticked and not a target
 * (`moveProjectOptions`), searched by name, on the API when `search` is given.
 * The caller closes its own menu in `onPick`.
 */
export function MoveProjectList({
  options,
  value,
  onPick,
  size,
  search,
}: {
  options: SearchListOption[];
  /** The project the moving sessions share, or null. */
  value: string | null;
  onPick: (projectId: string) => void;
  size?: 'sm' | 'md';
  search?: MoveProjectSearch;
}) {
  const { t } = useTranslation();
  return (
    <SearchList
      {...search}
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
