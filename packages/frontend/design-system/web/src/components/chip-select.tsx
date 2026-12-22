'use client';

import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, SearchIcon } from 'lucide-react';
import * as React from 'react';

import { ComboboxScope, enterWithNothingLit, walkPanes } from '../internal/combobox-scope';
import { SelectFailed } from '../internal/select-failed';
import { selectedFirst } from '../internal/selected-first';
import { cn } from '../lib/utils';
import { Link } from './link';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { ICON_ON_CAPS } from '../internal/icon-on-caps';

type ChipSelectOption = {
  value: string;
  label: string;
  /** A muted second line, searched as well as shown. */
  description?: string;
  /** A 15px mark before the label (an `AgentMark`, a glyph). */
  leading?: React.ReactNode;
  /** Extra words the search matches on, never shown. */
  keywords?: string;
  /** Mono label at 12px: branches, paths. */
  mono?: boolean;
  /** How many rows this option would leave, in mono before the check (a list's filter). */
  count?: number;
  disabled?: boolean;
};

/** The foot row either leaves the page (`href`, a new-tab link) or fires a callback. */
type ChipSelectAction = {
  label: string;
  /** Defaults to a plus. */
  icon?: React.ReactNode;
  /** Defaults to a chevron. */
  trailing?: React.ReactNode;
} & ({ href: string } | { onSelect: () => void });

/**
 * The two shapes these parts are drawn in.
 *
 * `chip` is the scope pickers on New session: a 248px listbox under a 34px
 * chip, 13px rows at 1.35, an underlined search row, the current row in blue.
 * `menu` is the composer's engine button, which the export draws as a menu: a
 * 252px pane of 13px rows at 1.47 with a tighter back row, a full-bleed search
 * hairlined on both edges, and the check as the only blue thing. `engine` is
 * the engine button's own pane (`AgentModelSelect`): the export's 36px rows of
 * 13.5px, so its list keeps the scale of the agent tabs above it and the
 * effort slider below.
 *
 * One prop rather than a class list per call site: a menu is not a chip with
 * six overrides.
 */
type ChipSelectDensity = 'chip' | 'menu' | 'engine';

/**
 * One row of a list, for sizing a pane in rows rather than in pixels.
 *
 * A hair under the row it measures (a `menu` row is 31.1px tall), which is the
 * artboard's own arithmetic: the last visible row is cut rather than flush, so
 * a list that continues says so without a scrollbar.
 */
const LIST_ROW: Record<ChipSelectDensity, number> = { chip: 29.6, menu: 30.5, engine: 35.5 };

/** A popup's width, when the call site does not set one. */
const POPUP_WIDTH: Record<ChipSelectDensity, number> = { chip: 248, menu: 252, engine: 280 };

function matches(option: ChipSelectOption, term: string) {
  if (!term) return true;
  const hay = `${option.label} ${option.description ?? ''} ${option.keywords ?? ''}`.toLowerCase();
  return hay.includes(term);
}

// Parts



/**
 * The keyboard and the screen reader for one pane: wrap the search, the list
 * and its rows in it, and ↑ ↓ move the highlight while the focus stays in the
 * search, Enter picks it, and the field announces it (Base UI Combobox,
 * inline, so the `ChipSelectPopup` around it stays the one surface).
 *
 * It picks nothing itself: Enter clicks the highlighted row, so a row's own
 * `onClick` is the one place a choice is made, by the pointer or the keys. It
 * filters nothing either: the caller narrows the rows from `query`, or hands
 * the query to the API.
 *
 * `autoHighlight` lights the first row as soon as there is a query, so typing
 * and Enter picks the best match; a pane that opens on a choice to make
 * (`ChipSelect`) passes `'always'` to light it before anything is typed.
 */
function ChipSelectCombobox({
  query,
  onQueryChange,
  autoHighlight = true,
  resetOn,
  onEnterUnlit,
  onBack,
  onSideArrow,
  children,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  autoHighlight?: boolean | 'always';
  /**
   * Changes when the pane shows other rows (another tab, a folder opened),
   * so the highlight starts again on them. Base UI keeps its highlight in a
   * store it offers no reset for, so this remounts the pane: never pass what
   * changes as the reader types, or the caret moves under them.
   */
  resetOn?: React.Key;
  /** Enter with nothing lit, in a pane that does not take its first row. */
  onEnterUnlit?: () => void;
  /** The way out of a pane inside another: ← at the search's start, Backspace in it empty. */
  onBack?: () => void;
  /** ← or → in an empty search that neither a drill row nor `onBack` took: a tab strip's walk. */
  onSideArrow?: (direction: 'left' | 'right') => void;
  children: React.ReactNode;
}) {
  const [list, setList] = React.useState<HTMLElement | null>(null);
  const scope = React.useMemo(
    () => ({
      registerList: setList,
      list,
      firstOnEnter: autoHighlight === 'always',
      onEnterUnlit,
      onBack,
      onSideArrow,
    }),
    [list, autoHighlight, onEnterUnlit, onBack, onSideArrow],
  );
  return (
    <ComboboxPrimitive.Root
      key={resetOn}
      inline
      open
      filter={null}
      inputValue={query}
      onInputValueChange={(next) => onQueryChange(next)}
      // The row's own onClick has made the choice; the combobox keeps none.
      onValueChange={(_value, details) => details.cancel()}
      // Root's types narrow `'always'` away; the core it hands its props to takes it.
      autoHighlight={autoHighlight as boolean}
    >
      <ComboboxScope.Provider value={scope}>{children}</ComboboxScope.Provider>
    </ComboboxPrimitive.Root>
  );
}

const TRIGGER_CLASSES =
  'group/chip-select inline-flex h-(--control-h-md) shrink-0 items-center gap-[7px] rounded-md border border-border-subtle bg-control px-3 text-[13.5px] whitespace-nowrap text-fg outline-none transition-[background-color,border-color,box-shadow] duration-fast ease-standard hover:border-border hover:bg-control-hover data-popup-open:border-primary data-popup-open:ring-3 data-popup-open:ring-ring focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0';

/**
 * The chip in the composer's scope band: 28px (the ramp's `sm`), borderless, muted, no chevron,
 * the hover wash on hover and while open. Four of them read as one sentence
 * on the grey band, which is why none of them is drawn as a control.
 */
const TAB_TRIGGER_CLASSES =
  'group/chip-select inline-flex h-(--control-h-sm) shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-[13px] whitespace-nowrap text-fg-muted outline-none transition-colors duration-fast ease-standard hover:bg-hover-surface hover:text-fg data-popup-open:bg-hover-surface data-popup-open:text-fg focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0';

/** `chip` on its own; `tab` is the borderless form inside the composer's scope band. */
type ChipSelectTriggerVariant = 'chip' | 'tab';

/** The chip. Pass `open` so the ring follows the popup. */
function ChipSelectTrigger({
  icon,
  open,
  placeholder,
  variant = 'chip',
  invalid = false,
  children,
  className,
  ...props
}: React.ComponentProps<'button'> & {
  icon?: React.ReactNode;
  open?: boolean;
  /** A pick is needed and there is none: the chip reads in the danger ink. Say why beside it. */
  invalid?: boolean;
  placeholder?: React.ReactNode;
  variant?: ChipSelectTriggerVariant;
}) {
  const empty = children === null || children === undefined || children === '';
  const tab = variant === 'tab';
  return (
    <button
      type="button"
      data-slot="chip-select-trigger"
      data-variant={variant}
      data-popup-open={open ? '' : undefined}
      aria-haspopup="listbox"
      aria-expanded={open}
      data-invalid={invalid || undefined}
      className={cn(tab ? TAB_TRIGGER_CLASSES : TRIGGER_CLASSES, invalid && 'text-danger', className)}
      {...props}
    >
      <span
        data-slot="chip-select-value"
        className={cn('truncate', empty && !invalid && 'text-field-placeholder')}
      >
        {icon ? (
          <span className={cn(ICON_ON_CAPS, tab ? 'mr-1.5 text-inherit' : 'mr-[7px] text-fg-subtle')}>
            {icon}
          </span>
        ) : null}
        {empty ? placeholder : children}
      </span>
      {tab ? null : (
        <ChevronDownIcon
          className={cn(
            'size-3 text-fg-subtle transition-transform duration-fast',
            open && 'rotate-180',
          )}
        />
      )}
    </button>
  );
}

/**
 * The listbox surface: 10px radius, 4px padding, the popover shadow.
 *
 * The density carries the pane's size, so a caller states one only to override
 * it (`RepositorySelect`, whose rows hold a branch cell). A `menu` pane takes
 * no height cap of its own: its list is capped in rows instead, so the search
 * row above it stays put while the models scroll.
 */
function ChipSelectPopup({
  density = 'chip',
  className,
  width,
  maxHeight,
  style,
  ...props
}: React.ComponentProps<typeof PopoverContent> & {
  density?: ChipSelectDensity;
  width?: number;
  maxHeight?: number;
}) {
  const height = maxHeight ?? (density === 'chip' ? 248 : undefined);
  return (
    <PopoverContent
      align="start"
      sideOffset={6}
      data-slot="chip-select-content"
      data-density={density}
      className={cn(
        'flex w-auto flex-col gap-0 overflow-x-hidden overflow-y-auto rounded-md border-0 bg-popover p-1 text-fg shadow-popover [scrollbar-width:thin]',
        className,
      )}
      style={{ width: width ?? POPUP_WIDTH[density], maxHeight: height, ...style }}
      {...props}
    />
  );
}

const SEARCH_CLASSES: Record<ChipSelectDensity, string> = {
  chip: 'mb-1 border-b px-[9px] py-1.5',
  // Full-bleed and hairlined above as well as below: in the engine pane it
  // divides the agent it belongs to from that agent's models, rather than
  // sitting under a heading the way a chip's search does.
  menu: '-mx-1 my-1 border-y px-[13px] py-[5px]',
  engine: 'my-1 border-b px-2.5 py-1.5',
};

/**
 * The sticky search row: glyph, borderless input.
 *
 * `row` is a hairlined row across the pane. `boxed` is a filled box on the
 * rows' own grid: their side padding, their gap and, with `leadingSize`, their
 * leading slot, so the glyph centres over the rows' marks and the typed text
 * starts where their labels do.
 */
function ChipSelectSearch({
  density = 'chip',
  variant = 'row',
  leadingSize = 'mark',
  icon,
  trailing,
  className,
  ...props
}: Omit<React.ComponentProps<'input'>, 'type'> & {
  density?: ChipSelectDensity;
  variant?: 'row' | 'boxed';
  leadingSize?: ChipSelectLeadingSize;
  /** In place of the magnifier, for a field that takes something else (a path). */
  icon?: React.ReactNode;
  /** A quiet note at the row's end, after the text (the host's home). */
  trailing?: React.ReactNode;
}) {
  const boxed = variant === 'boxed';
  const combobox = React.useContext(ComboboxScope);
  const { onKeyDown, ...inputProps } = props;
  const inputClasses = cn(
    'min-w-0 flex-1 bg-transparent p-0 text-fg outline-none placeholder:text-field-placeholder',
    boxed ? 'text-[13px]' : 'text-[12.5px]',
    className,
  );
  return (
    <div
      data-slot="chip-select-search"
      className={cn(
        'sticky top-0 z-1 flex items-center',
        boxed
          ? cn('mb-1 h-(--control-h-md) rounded-sm bg-control px-2.5', ROW_GAP[density])
          : cn('gap-[7px] border-border-subtle bg-popover', SEARCH_CLASSES[density]),
      )}
    >
      {boxed ? (
        <ChipSelectLeading size={leadingSize}>
          {icon ?? <SearchIcon className="size-3.5" />}
        </ChipSelectLeading>
      ) : (
        <span className="flex shrink-0 text-fg-subtle [&_svg:not([class*=size-])]:size-3.5">
          {icon ?? <SearchIcon />}
        </span>
      )}
      {combobox ? (
        <ComboboxPrimitive.Input
          // biome-ignore lint/a11y/noAutofocus: the search is the reason the popup opened
          autoFocus
          className={inputClasses}
          {...withoutValue(inputProps)}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (!event.defaultPrevented) enterWithNothingLit(combobox, event);
            walkPanes(combobox, event);
          }}
        />
      ) : (
        <input
          // biome-ignore lint/a11y/noAutofocus: the search is the reason the popup opened
          autoFocus
          type="text"
          className={inputClasses}
          {...props}
        />
      )}
      {trailing}
    </div>
  );
}

/** In a combobox the root holds the query, so a value or onChange here would fight it. */
function withoutValue<P extends { value?: unknown; defaultValue?: unknown; onChange?: unknown }>({
  value: _value,
  defaultValue: _defaultValue,
  onChange: _onChange,
  ...rest
}: P) {
  return rest;
}

const BACK_CLASSES: Record<ChipSelectDensity, string> = {
  chip: 'mb-1 gap-[7px] border-b border-border-subtle px-[9px] py-1.5 text-[12.5px]',
  // A row of the menu it heads, not a header over it: the search row below
  // carries the divider.
  menu: 'gap-2 rounded-sm px-2.5 py-[3px] text-[13px] leading-[1.47] hover:bg-hover-surface',
  engine: 'gap-2 rounded-sm px-2.5 py-1.5 text-[13.5px] hover:bg-hover-surface',
};

/** The back row of a nested pane ("‹ Branch for xrp-mobile"). */
function ChipSelectBack({
  density = 'chip',
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & { density?: ChipSelectDensity }) {
  return (
    <button
      type="button"
      data-slot="chip-select-back"
      className={cn(
        'flex w-full items-center bg-popover text-left text-fg outline-none focus-visible:bg-hover-surface',
        BACK_CLASSES[density],
        className,
      )}
      {...props}
    >
      <ChevronLeftIcon className="size-3.5 shrink-0 text-fg-subtle" />
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}

/** A heading over a run of rows ("Start in"), in the eyebrow's small caps. */
function ChipSelectHeading({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="chip-select-heading"
      className={cn(
        'px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-[0.06em] text-fg-subtle uppercase',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The tab row under the search of a pane that holds several lists (Where it
 * runs: Hosts, Cloud): the labels in a row with a 2px bar under the one on
 * and a hairline under them all. The search filters the tab that is on.
 */
function ChipSelectTabs({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="tablist"
      data-slot="chip-select-tabs"
      className={cn(
        '-mt-1 mb-1 flex shrink-0 gap-4 border-b border-border-subtle px-2.5',
        className,
      )}
      {...props}
    />
  );
}

/** One tab of `ChipSelectTabs`, with how many rows it holds in mono. */
function ChipSelectTab({
  selected = false,
  count,
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & { selected?: boolean; count?: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      data-slot="chip-select-tab"
      className={cn(
        'relative flex h-9 items-center gap-1.5 text-[13px] text-fg-muted outline-none transition-colors duration-fast hover:text-fg focus-visible:text-fg aria-selected:text-fg',
        className,
      )}
      {...props}
    >
      {children}
      {count === undefined ? null : (
        <span className="figures font-mono text-[11px] text-fg-subtle">{count}</span>
      )}
      <span
        aria-hidden
        className={cn(
          'absolute inset-x-0 -bottom-px h-0.5 rounded-pill',
          selected ? 'bg-fg' : 'bg-transparent',
        )}
      />
    </button>
  );
}

const ITEM_CLASSES =
  'flex w-full cursor-default items-center rounded-sm px-2.5 py-1.5 text-left text-[13px] text-fg outline-hidden select-none transition-colors duration-instant hover:bg-hover-surface focus-visible:bg-hover-surface data-highlighted:bg-hover-surface data-disabled:pointer-events-none data-disabled:opacity-40';

/** The gap after a row's leading slot, shared with a boxed search. */
const ROW_GAP: Record<ChipSelectDensity, string> = {
  chip: 'gap-2.5',
  menu: 'gap-[9px]',
  engine: 'gap-2.5',
};

const ITEM_DENSITY: Record<ChipSelectDensity, string> = {
  chip: 'leading-[1.35]',
  menu: 'leading-[1.47]',
  engine: 'min-h-9 py-1 text-[13.5px] leading-[1.35]',
};

/**
 * The leading slot's width, fixed so every row's label starts on one line:
 * `mark` holds a 15px glyph (an `AgentMark`, an icon), `avatar` a 20px
 * `BotAvatar`.
 */
type ChipSelectLeadingSize = 'mark' | 'avatar';

const LEADING_WIDTH: Record<ChipSelectLeadingSize, string> = {
  mark: 'w-[15px]',
  avatar: 'w-5',
};

function ChipSelectLeading({
  size,
  children,
}: {
  size: ChipSelectLeadingSize;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 justify-center text-fg-subtle [&_svg:not([class*=size-])]:size-[15px]',
        LEADING_WIDTH[size],
      )}
    >
      {children}
    </span>
  );
}

/**
 * One option row: leading mark, label and description, the check when selected.
 *
 * The densities disagree about what "current" looks like, and that is the
 * point of them: a chip's current row goes blue, because the chip row above it
 * is a statement of scope and the listbox is how you change it; a menu's row
 * keeps its ink and lets the check be the only blue thing. `trailing` replaces
 * the check slot outright for a row that ends in something else — the engine
 * pane's agents, which end in a chevron into their models.
 */
function ChipSelectItem({
  density = 'chip',
  selected,
  leading,
  leadingSize = 'mark',
  description,
  mono,
  trailing,
  count,
  drills,
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & {
  density?: ChipSelectDensity;
  selected?: boolean;
  leading?: React.ReactNode;
  leadingSize?: ChipSelectLeadingSize;
  description?: React.ReactNode;
  mono?: boolean;
  trailing?: React.ReactNode;
  /** In mono before the check. */
  count?: number;
  /** The row opens a pane of its own, so → in the combobox's search opens it as a click does. */
  drills?: boolean;
}) {
  const combobox = React.useContext(ComboboxScope);
  const value = React.useId();
  const rowProps = {
    'aria-selected': selected,
    'data-slot': 'chip-select-option',
    'data-selected': selected || undefined,
    'data-drill': drills ? '' : undefined,
    className: cn(
      ITEM_CLASSES,
      ROW_GAP[density],
      ITEM_DENSITY[density],
      selected && density === 'chip' && 'text-link',
      className,
    ),
  };
  const content = (
    <>
      {leading ? <ChipSelectLeading size={leadingSize}>{leading}</ChipSelectLeading> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate', mono && 'figures text-xs leading-[1.45]')}>{children}</span>
        {description ? (
          <span className="truncate text-[11px] leading-[1.35] text-fg-subtle">{description}</span>
        ) : null}
      </span>
      {count === undefined ? null : (
        <span className="figures shrink-0 text-xs text-fg-subtle">{count}</span>
      )}
      {trailing ?? (
        <span
          className={cn(
            'flex w-3.5 shrink-0 items-center justify-center',
            density !== 'chip' && 'text-link',
          )}
        >
          {selected ? <CheckIcon className="size-3.5" strokeWidth={2.5} /> : null}
        </span>
      )}
    </>
  );
  if (combobox) {
    // The combobox owns the highlight (`data-highlighted`), the row's id and its disabled state.
    const { disabled: disabledProp, onClick, ...rest } = props;
    const disabled = Boolean(disabledProp || props['data-disabled' as keyof typeof props]);
    return (
      <ComboboxPrimitive.Item
        value={value}
        disabled={disabled}
        {...rowProps}
        // A div, as Base UI asks, so a row never takes the focus from the search;
        // a row's handlers are the same whatever element carries them.
        {...(rest as unknown as Omit<React.ComponentProps<typeof ComboboxPrimitive.Item>, 'ref'>)}
        // A div has no disabled of its own to swallow the click, as a button's did.
        onClick={(event) => {
          if (!disabled) onClick?.(event as unknown as React.MouseEvent<HTMLButtonElement>);
        }}
      >
        {content}
      </ComboboxPrimitive.Item>
    );
  }
  return (
    <button
      type="button"
      role="option"
      {...rowProps}
      {...props}
    >
      {content}
    </button>
  );
}

/**
 * The one line a pane shows instead of rows: "No host matches.", or — with
 * `live`, announced to screen readers — "Loading hosts…" while the list is
 * still being read. Without it a chip disabled until its query settles looks
 * like one the workspace may not use, and "No repository matches." while the
 * repositories are in flight is false.
 */
function ChipSelectEmpty({
  live,
  className,
  ...props
}: React.ComponentProps<'div'> & { live?: boolean }) {
  return (
    <div
      data-slot="chip-select-empty"
      aria-live={live ? 'polite' : undefined}
      className={cn('px-3 py-3.5 text-center text-[12.5px] wrap-anywhere text-fg-muted', className)}
      {...props}
    />
  );
}

/**
 * The body of a pane: its rows, or the one line saying why there are none.
 *
 * `rows` caps the box in rows of the density, sized from `total` (the pane's
 * whole list) rather than from what a search left, or the box would resize
 * under the cursor with every keystroke.
 *
 * The list is the only part of a pane that scrolls, so the back row, search and
 * action band never move and no row slides under them; scrolling the whole
 * popup would show rows in its padding above the sticky search.
 */
function ChipSelectList({
  density = 'chip',
  rows,
  total = 0,
  loading = false,
  loadingText = 'Loading…',
  emptyText,
  empty,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  density?: ChipSelectDensity;
  /** Rows visible before it scrolls. Unset: the popup's own height governs. */
  rows?: number;
  total?: number;
  loading?: boolean;
  loadingText?: React.ReactNode;
  emptyText?: React.ReactNode;
  /** Nothing to show: the filtered list came back empty. */
  empty?: boolean;
}) {
  const capped =
    rows === undefined
      ? undefined
      : Math.min(rows, Math.max(1, total)) * LIST_ROW[density] + 2;

  const registerList = React.useContext(ComboboxScope)?.registerList;
  const listProps = {
    'data-slot': 'chip-select-list',
    className: cn(
      'min-h-0 overflow-y-auto',
      // A capped list measures its content only, so a caller's padding adds to the cap
      // instead of clipping the last row.
      rows === undefined ? '[scrollbar-width:thin]' : 'box-content [scrollbar-width:none]',
      className,
    ),
    style: capped === undefined ? style : { maxHeight: capped, ...style },
  };
  const body = loading ? (
    <ChipSelectEmpty live>{loadingText}</ChipSelectEmpty>
  ) : empty ? (
    <ChipSelectEmpty>{emptyText}</ChipSelectEmpty>
  ) : (
    children
  );
  if (registerList) {
    return (
      <ComboboxPrimitive.List
        ref={registerList}
        {...listProps}
        {...props}
        onKeyDown={(event) => {
          // Enter on a control inside a row (a favourite's star) is that
          // control's; the list would click the highlighted row instead.
          if (event.key === 'Enter' && event.target !== event.currentTarget) {
            event.preventBaseUIHandler();
          }
          props.onKeyDown?.(event as unknown as React.KeyboardEvent<HTMLDivElement>);
        }}
      >
        {body}
      </ComboboxPrimitive.List>
    );
  }
  return (
    <div {...listProps} {...props}>
      {body}
    </div>
  );
}

/**
 * The pinned band at the foot for "Add host…": a plus, the label, a chevron.
 *
 * It takes the whole action and dispatches it: `onClose` runs first either
 * way, then an `onSelect` action fires; an `href` action is a `Link` in a new
 * tab, drawn as a row rather than in the link blue.
 */
function ChipSelectActionRow({
  action,
  onClose,
  className,
}: {
  action: ChipSelectAction;
  onClose: () => void;
  className?: string;
}) {
  const classes = cn(ITEM_CLASSES, 'gap-2.5', className);
  const content = (
    <>
      <span
        aria-hidden
        className="flex shrink-0 text-fg-subtle [&_svg:not([class*=size-])]:size-[15px]"
      >
        {action.icon ?? <PlusGlyph />}
      </span>
      <span className="min-w-0 flex-1 truncate">{action.label}</span>
      <span
        aria-hidden
        className="flex shrink-0 text-fg-subtle [&_svg:not([class*=size-])]:size-3.5"
      >
        {action.trailing ?? <ChevronRightIcon />}
      </span>
    </>
  );
  return (
    <div
      data-slot="chip-select-footer"
      className="-mx-1 -mb-1 mt-1 border-t border-border-subtle p-1"
    >
      {'href' in action ? (
        <Link
          href={action.href}
          target="_blank"
          rel="noopener noreferrer"
          data-slot="chip-select-action"
          className={cn(classes, 'text-fg hover:no-underline')}
          onClick={onClose}
        >
          {content}
        </Link>
      ) : (
        <button
          type="button"
          data-slot="chip-select-action"
          className={classes}
          onClick={() => {
            onClose();
            action.onSelect();
          }}
        >
          {content}
        </button>
      )}
    </div>
  );
}

function PlusGlyph() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </svg>
  );
}

// The single-value picker

/**
 * ChipSelect — a scope decision stated as a chip: "Run X in **XRP Mobile**
 * on host **mac-studio**, repo **xrp-mobile**, branch **main**". Four in a
 * row on New session, so the row reads as a sentence instead of a form.
 *
 * Every one filters, and the current option leads the list. When the list can
 * grow, a pinned action band ("Add host…") ends in a chevron, because it
 * opens something rather than choosing.
 *
 * Built on Popover, with the pane a `ChipSelectCombobox` for the keys and the
 * screen reader. The parts are exported so a multi-pane picker such as
 * `RepositorySelect` is the same chip, rows and keys.
 *
 * ```tsx
 * <ChipSelect
 *   value={host}
 *   onValueChange={setHost}
 *   options={hosts}
 *   icon={<CpuIcon />}
 *   aria-label="Host"
 *   searchPlaceholder="Search hosts…"
 *   emptyText="No host matches."
 *   action={{ label: 'Add host…', onSelect: openAddHost }}
 * />
 * ```
 */
function ChipSelect({
  options,
  value,
  onValueChange,
  icon,
  placeholder,
  searchPlaceholder = 'Search…',
  emptyText = 'No matches.',
  loading = false,
  loadingText = 'Loading…',
  onQueryChange,
  more,
  failed,
  action,
  width,
  maxHeight,
  variant,
  invalid,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  options: ChipSelectOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  icon?: React.ReactNode;
  placeholder?: React.ReactNode;
  searchPlaceholder?: string;
  emptyText?: string;
  /** The options are still being fetched: the chip stays live and says so. */
  loading?: boolean;
  loadingText?: string;
  /**
   * Hands the search to the caller. Each change of the typed text goes out
   * here (and `''` when the popup closes), and `options` is taken as the
   * answer, never filtered again in the browser. Use it once the list comes
   * from an endpoint that can hold more than one page: point it at the query
   * that fetches the options, debounce there, and set `loading` while the
   * answer is in flight. Keep the selected option in `options` so the chip
   * can still name it.
   */
  onQueryChange?: (query: string) => void;
  /** What the caller's answer left out ("12 more: type to narrow"), under the rows. */
  more?: React.ReactNode;
  /**
   * The caller's read failed: what failed and the way to try again, under
   * the list, so it is never scrolled out of sight.
   */
  failed?: React.ReactNode;
  action?: ChipSelectAction;
  width?: number;
  maxHeight?: number;
  variant?: ChipSelectTriggerVariant;
  /** A pick is needed and there is none (`ChipSelectTrigger`). */
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  // The option chosen when the popup opened leads the list (`selectedFirst`).
  const [pinned, setPinned] = React.useState<string | null>(null);
  const term = query.trim().toLowerCase();
  const visible = selectedFirst(
    onQueryChange ? options : options.filter((option) => matches(option, term)),
    pinned ? [pinned] : [],
    (option) => option.value,
  );
  const selected = options.find((option) => option.value === value) ?? null;

  function choose(option: ChipSelectOption) {
    onValueChange(option.value);
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setPinned(value);
        if (!next && query !== '') {
          setQuery('');
          onQueryChange?.('');
        }
      }}
    >
      <PopoverTrigger
        render={
          <ChipSelectTrigger
            icon={icon}
            open={open}
            placeholder={placeholder}
            variant={variant}
            invalid={invalid}
            aria-label={ariaLabel}
            disabled={disabled}
            className={className}
          >
            {selected ? selected.label : null}
          </ChipSelectTrigger>
        }
      />
      <ChipSelectPopup width={width} maxHeight={maxHeight}>
        <ChipSelectCombobox
          query={query}
          onQueryChange={(next) => {
            setQuery(next);
            onQueryChange?.(next);
          }}
          autoHighlight="always"
        >
          <ChipSelectSearch placeholder={searchPlaceholder} aria-label={searchPlaceholder} />
          <ChipSelectList
            aria-label={ariaLabel}
            loading={loading}
            loadingText={loadingText}
            emptyText={emptyText}
            empty={visible.length === 0}
          >
            {visible.map((option) => (
              <ChipSelectItem
                key={option.value}
                selected={option.value === value}
                leading={option.leading}
                description={option.description}
                mono={option.mono}
                count={option.count}
                disabled={option.disabled}
                data-disabled={option.disabled || undefined}
                onClick={() => choose(option)}
              >
                {option.label}
              </ChipSelectItem>
            ))}
            {more && visible.length ? <ChipSelectEmpty>{more}</ChipSelectEmpty> : null}
          </ChipSelectList>
          {failed ? <SelectFailed>{failed}</SelectFailed> : null}
        </ChipSelectCombobox>
        {action ? (
          <ChipSelectActionRow action={action} onClose={() => setOpen(false)} />
        ) : null}
      </ChipSelectPopup>
    </Popover>
  );
}

export {
  ChipSelect,
  ChipSelectActionRow,
  ChipSelectCombobox,
  ChipSelectBack,
  ChipSelectEmpty,
  ChipSelectHeading,
  ChipSelectItem,
  ChipSelectList,
  ChipSelectPopup,
  ChipSelectSearch,
  ChipSelectTab,
  ChipSelectTabs,
  ChipSelectTrigger,
};
export type { ChipSelectAction, ChipSelectDensity, ChipSelectOption, ChipSelectTriggerVariant };
