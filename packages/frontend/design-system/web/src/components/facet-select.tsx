'use client';

import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';

import { cn } from '../lib/utils';
import { ChipSelectPopup } from './chip-select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './dropdown-menu';
import { Popover, PopoverTrigger } from './popover';
import { SearchList, type SearchListOption } from './search-list';

const TRIGGER_CLASSES =
  'inline-flex shrink-0 items-center rounded-pill whitespace-nowrap outline-none transition-[background-color,color,transform] duration-instant ease-standard select-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:shrink-0';

const TRIGGER_VARIANT = {
  pill: 'h-(--control-h-sm) gap-1.75 bg-hover-surface px-3 text-[13.5px] text-fg hover:bg-control-hover active:scale-[0.975] data-popup-open:bg-selected-surface data-set:bg-selected-surface data-set:text-selected-fg [&_svg:not([class*=size-])]:size-3.25',
  labelled:
    'gap-1.5 bg-hover-surface px-3 text-[13px] text-fg hover:bg-selected-surface data-popup-open:bg-selected-surface data-set:bg-selected-surface',
} as const;

type FacetVariant = keyof typeof TRIGGER_VARIANT;

/**
 * The `labelled` trigger's rung on the control ramp: `md` (34px) beside a
 * form's fields, `sm` (28px) in a filter row of `sm` pill tabs and a `sm`
 * search, so the row stands at one height. The `pill` trigger has its own.
 */
const LABELLED_SIZE = {
  sm: 'h-(--control-h-sm)',
  md: 'h-(--control-h-md)',
} as const;

type FacetSize = keyof typeof LABELLED_SIZE;

/**
 * The trigger both facets share: its props, spread onto a menu's or a
 * popover's trigger. `current` is the picked option's label, `set` whether it
 * narrows the list.
 */
function facetTriggerProps({
  label,
  current,
  set,
  variant,
  size,
  icon,
  className,
}: {
  label: string;
  current: React.ReactNode;
  set: boolean;
  variant: FacetVariant;
  size: FacetSize;
  icon?: React.ReactNode;
  className?: string;
}) {
  return {
    'data-slot': 'facet-select',
    'data-variant': variant,
    'data-set': set || undefined,
    'aria-label': variant === 'pill' ? label : undefined,
    className: cn(
      TRIGGER_CLASSES,
      TRIGGER_VARIANT[variant],
      variant === 'labelled' && LABELLED_SIZE[size],
      className,
    ),
    children: (
      <>
        {variant === 'pill' ? (
          <>
            {icon}
            <span className="max-w-50 truncate">{set ? current : label}</span>
          </>
        ) : (
          <>
            <span className="text-fg-muted">{label}</span>
            <span className="max-w-50 truncate">{current}</span>
          </>
        )}
        <ChevronDownIcon className="size-3! text-fg-subtle" />
      </>
    ),
  };
}

type FacetOption = {
  value: string;
  label: React.ReactNode;
  /** How many rows this option would leave, in mono before the check. */
  count?: number;
};

/**
 * FacetSelect — one facet of a list's filter, picked from a short menu: Plan's
 * Project and Milestone, the pull-request queue's Difficulty, Checks and
 * Waiting. The first option is the facet unset ("All", "Any time"); any other
 * pick lights the trigger on the selected wash, so a narrowed list never looks
 * like the whole one. The menu is radio rows with the count each would leave
 * and the check.
 *
 * Two triggers, one per surface:
 * - `pill` (28px, the ramp's `sm`; Plan's board): the icon, then the facet's name while unset
 *   or the picked option's label, then the chevron; picked, it takes the
 *   selected ink.
 * - `labelled` (34px, or 28px at `size="sm"` in a row of `sm` controls; the queue's row): the facet's name in muted ink, the
 *   current option in full ink, the chevron. The name stays, because the
 *   queue shows every facet at once.
 *
 * A facet over a fixed set (the lanes, the checks) is this radio menu; one
 * over a list the workspace grows (Plan's milestones) is
 * `SearchableFacetSelect`, on the same trigger, and `SearchableFacetMultiSelect`
 * when the reader may pick several (Plan's projects). Several independent facets of
 * one menu (the sessions filter) stay `DropdownMenuSub`s; this is a facet
 * that sits on the page.
 *
 * ```tsx
 * <FacetSelect label="Difficulty" options={lanes} value={lane} onValueChange={setLane} />
 * ```
 */
function FacetSelect({
  label,
  options,
  value,
  onValueChange,
  variant = 'labelled',
  size = 'md',
  icon,
  menuWidth,
  className,
}: {
  label: string;
  options: FacetOption[];
  value: string;
  onValueChange: (value: string) => void;
  variant?: FacetVariant;
  /** The `labelled` trigger's height; `md` unless the row around it is `sm`. */
  size?: FacetSize;
  /** The `pill` trigger's leading glyph (a folder, a milestone diamond). */
  icon?: React.ReactNode;
  menuWidth?: number;
  className?: string;
}) {
  const current = options.find((o) => o.value === value) ?? options[0];
  const set = current !== undefined && current !== options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        {...facetTriggerProps({
          label,
          current: current?.label,
          set,
          variant,
          size,
          icon,
          className,
        })}
      />
      <DropdownMenuContent style={{ minWidth: menuWidth ?? (variant === 'pill' ? 240 : 200) }}>
        <DropdownMenuRadioGroup value={current?.value} onValueChange={(next) => onValueChange(String(next))}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              count={option.count}
              closeOnClick
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What both searchable facets take from their caller, besides the value. */
type SearchableFacetProps = {
  label: string;
  options: SearchListOption[];
  searchPlaceholder: string;
  emptyText: (query: string) => React.ReactNode;
  variant?: FacetVariant;
  /** The `labelled` trigger's height; `md` unless the row around it is `sm`. */
  size?: FacetSize;
  icon?: React.ReactNode;
  menuWidth?: number;
  className?: string;
  /**
   * The API searches: each change of the typed text goes to `onQueryChange`
   * (and `''` when the popup closes), `options` are its answer, and `more`
   * says what the answer left out. `SearchList`'s props of the same names.
   */
  search?: {
    onQueryChange: (query: string) => void;
    loading?: boolean;
    loadingText?: React.ReactNode;
    more?: React.ReactNode;
  };
  /** The options' read failed: what failed and the way to try again. */
  failed?: React.ReactNode;
};

/**
 * The body both searchable facets share: the trigger, the popup and the
 * `SearchList` in it. The public facet says what is picked (`current` on the
 * trigger, `checked` in the list) and what a pick does; `onPick` gets `close`
 * for a pick that ends the choice.
 */
function SearchableFacet({
  label,
  options,
  searchPlaceholder,
  emptyText,
  variant = 'labelled',
  size = 'md',
  icon,
  menuWidth = 272,
  className,
  search,
  failed,
  current,
  set,
  checked,
  onPick,
}: SearchableFacetProps & {
  current: React.ReactNode;
  set: boolean;
  checked: string | readonly string[];
  onPick: (option: SearchListOption, selected: boolean, close: () => void) => void;
}) {
  const [open, setOpen] = React.useState(false);
  // Every close, a pick's included: the field empties with the popup, and so
  // must the search it asked for, or the reopened list stays narrowed by it.
  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next) search?.onQueryChange('');
  };
  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger
        {...facetTriggerProps({ label, current, set, variant, size, icon, className })}
      />
      <ChipSelectPopup density="menu" width={menuWidth} className="p-0">
        <SearchList
          aria-label={label}
          options={options}
          value={checked}
          onPick={(option, selected) => onPick(option, selected, () => openChange(false))}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
          {...search}
          failed={failed}
        />
      </ChipSelectPopup>
    </Popover>
  );
}

/**
 * SearchableFacetSelect — `FacetSelect`'s trigger over a list the workspace
 * grows: Plan's Milestone. It opens the Bots picker's shape, a
 * `SearchList` with the count and the check on each row, and a pick closes it.
 * The first option is still the facet unset, and lights nothing.
 *
 * ```tsx
 * <SearchableFacetSelect
 *   variant="pill"
 *   label="Project"
 *   icon={<FolderIcon />}
 *   options={projects}
 *   value={project}
 *   onValueChange={setProject}
 *   searchPlaceholder="Search projects"
 *   emptyText={(query) => `Nothing matches “${query}”.`}
 * />
 * ```
 */
function SearchableFacetSelect({
  value,
  onValueChange,
  ...props
}: SearchableFacetProps & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const current = props.options.find((o) => o.value === value) ?? props.options[0];
  return (
    <SearchableFacet
      {...props}
      current={current?.label}
      set={current !== undefined && current !== props.options[0]}
      checked={current?.value ?? ''}
      onPick={(option, _selected, close) => {
        onValueChange(option.value);
        close();
      }}
    />
  );
}

/** The rows a set checks: the picked options, or the unset one while nothing is picked. */
function checkedValues(picked: readonly FacetOption[], unset: FacetOption | undefined): string[] {
  if (picked.length) return picked.map((o) => o.value);
  if (unset) return [unset.value];
  return [];
}

/**
 * SearchableFacetMultiSelect — `SearchableFacetSelect` over a set: Plan's
 * Project, where a reader follows several projects at once. Its rows are
 * checks, and the popup stays open while they are toggled. The first option
 * is still the facet unset ("All projects"): it is checked while nothing is,
 * and picking it clears the set. The trigger reads the first picked option's
 * label, then `+N` in mono for the rest, and lights like a single pick.
 *
 * ```tsx
 * <SearchableFacetMultiSelect
 *   variant="pill"
 *   label="Project"
 *   icon={<FolderIcon />}
 *   options={[{ value: 'all', label: 'All projects' }, ...projects]}
 *   values={picked}
 *   onValuesChange={setPicked}
 *   searchPlaceholder="Search projects"
 *   emptyText={(query) => `Nothing matches “${query}”.`}
 * />
 * ```
 */
function SearchableFacetMultiSelect({
  values,
  onValuesChange,
  ...props
}: SearchableFacetProps & {
  /** The options picked, in the order they were picked; empty is the facet unset. */
  values: readonly string[];
  onValuesChange: (values: string[]) => void;
}) {
  const unset = props.options[0];
  const picked = props.options.filter((o) => o !== unset && values.includes(o.value));
  const first = values.map((value) => picked.find((o) => o.value === value)).find(Boolean);
  return (
    <SearchableFacet
      {...props}
      current={
        picked.length > 1 ? (
          <>
            {first?.label}{' '}
            <span className="figures font-mono text-[11.5px]">+{picked.length - 1}</span>
          </>
        ) : (
          first?.label
        )
      }
      set={picked.length > 0}
      checked={checkedValues(picked, unset)}
      onPick={(option, selected) => {
        if (option === unset) return onValuesChange([]);
        const rest = values.filter((value) => value !== option.value);
        onValuesChange(selected ? [...rest, option.value] : rest);
      }}
    />
  );
}

export { FacetSelect, SearchableFacetMultiSelect, SearchableFacetSelect };
export type { FacetOption };
