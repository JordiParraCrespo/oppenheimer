import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  DropdownMenuValue,
  IconButton,
  SearchList,
} from '@oppenheimer/design-system-web';
import { SlidersVertical } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import type { InboxFilter } from '../lib/inbox-filter';
import { ALL_PROJECTS, type InboxTypeFilter, typesFor } from '../lib/inbox-search';

export interface InboxFacetOption {
  value: string;
  label: string;
  count: number;
}

/**
 * The filter button beside the count and its menu (the frame's
 * `.op-filtermenu`): Type and Project, each option with its count, then Show
 * done, Show pull requests and Clear filters. Type offers Pull requests only
 * while they are shown. Lit while open or while anything is narrowed.
 * Props only: the list owns the filter, because it draws what it narrows.
 */
export function InboxFilterMenu({
  filter,
  typeCounts,
  projects,
  showDone,
  pullsShown,
  dirty,
  onTypeChange,
  onProjectChange,
  onShowDoneChange,
  onPullsShownChange,
  onClear,
  size = 'sm',
}: {
  filter: InboxFilter;
  typeCounts: Record<InboxTypeFilter, number>;
  /** Every project with an item, No project last, and All first. */
  projects: InboxFacetOption[];
  showDone: boolean;
  pullsShown: boolean;
  dirty: boolean;
  onTypeChange: (type: InboxTypeFilter) => void;
  onProjectChange: (project: string | null) => void;
  onShowDoneChange: (show: boolean) => void;
  onPullsShownChange: (shown: boolean) => void;
  onClear: () => void;
  /** The button's size: the head's (`useInboxHeadControl`). */
  size?: 'xs' | 'sm';
}) {
  const { t } = useTranslation();
  const projectValue = filter.project ?? ALL_PROJECTS;
  const projectLabel =
    filter.project === null
      ? t('inbox.filter.any')
      : (projects.find((option) => option.value === filter.project)?.label ?? '');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton
            size={size}
            variant="quiet"
            aria-label={t('inbox.filter.label')}
            data-dirty={dirty || undefined}
          />
        }
      >
        <SlidersVertical />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={6} className="min-w-57.5">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            {t('inbox.filter.type')}
            <DropdownMenuValue>
              {filter.type === 'all' ? t('inbox.filter.any') : t(`inbox.type.${filter.type}`)}
            </DropdownMenuValue>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={filter.type}
              onValueChange={(next) => onTypeChange(next as InboxTypeFilter)}
            >
              {typesFor(pullsShown).map((type) => (
                <DropdownMenuRadioItem key={type} value={type} count={typeCounts[type]}>
                  {t(`inbox.type.${type}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            {t('inbox.filter.project')}
            <DropdownMenuValue>{projectLabel}</DropdownMenuValue>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-68 p-0">
            <SearchList
              aria-label={t('inbox.filter.project')}
              options={projects}
              value={projectValue}
              onPick={(option) =>
                onProjectChange(option.value === ALL_PROJECTS ? null : option.value)
              }
              searchPlaceholder={t('common.search.projects')}
              emptyText={(query) => t('common.search.noMatch', { query })}
            />
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSeparator />

        <DropdownMenuCheckboxItem checked={showDone} onCheckedChange={onShowDoneChange}>
          {t('inbox.filter.showDone')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={pullsShown} onCheckedChange={onPullsShownChange}>
          {t('inbox.filter.showPulls')}
        </DropdownMenuCheckboxItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem disabled={!dirty} onClick={onClear}>
          {t('inbox.filter.clear')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
