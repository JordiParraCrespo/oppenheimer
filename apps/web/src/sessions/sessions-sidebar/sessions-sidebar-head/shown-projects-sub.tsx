import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuValue,
  SearchList,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { FilterOption } from '../lib/session-filters';
import { SearchListFoot } from './search-list-foot';

/**
 * Which projects the sidebar draws: a check per project, under a search, with
 * Show all at the foot. The menu stays open so several can be toggled in one
 * go.
 */
export function ShownProjectsSub({
  projects,
  hidden,
  hiddenCount,
  onShownChange,
  onShowAll,
}: {
  projects: FilterOption[];
  hidden: readonly string[];
  hiddenCount: number;
  onShownChange: (id: string, shown: boolean) => void;
  onShowAll: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={projects.length === 0}>
        {t('sessions.filters.shown')}
        <DropdownMenuValue>
          {hiddenCount === 0
            ? t('sessions.filters.shownAll')
            : t('sessions.filters.shownSome', {
                shown: projects.length - hiddenCount,
                total: projects.length,
              })}
        </DropdownMenuValue>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-68 p-0">
        <SearchList
          aria-label={t('sessions.filters.shown')}
          options={projects}
          value={projects
            .filter((project) => !hidden.includes(project.value))
            .map((project) => project.value)}
          onPick={(project, shown) => onShownChange(project.value, shown)}
          searchPlaceholder={t('common.search.projects')}
          emptyText={(query) => t('common.search.noMatch', { query })}
        />
        <SearchListFoot>
          <DropdownMenuItem disabled={hiddenCount === 0} onClick={onShowAll} closeOnClick={false}>
            {t('sessions.filters.showAll')}
          </DropdownMenuItem>
        </SearchListFoot>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
