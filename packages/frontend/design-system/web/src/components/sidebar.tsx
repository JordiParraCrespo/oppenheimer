'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { ChevronDownIcon, PanelLeftIcon, SearchIcon, XIcon } from 'lucide-react';
import * as React from 'react';
import { useControlled } from '../hooks/use-controlled';
import { useIsMobile } from '../hooks/use-mobile';
import { cn } from '../lib/utils';
import { Button } from './button';
import { dragIgnore, useSortableControl } from './drag';
import { Input } from './input';
import { Separator } from './separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../internal/sheet';
import { SidebarSectionHandle } from '../internal/sidebar-section-handle';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

const SIDEBAR_COOKIE_NAME = 'sidebar_state';
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SIDEBAR_WIDTH = '16.5rem'; // 264px — the system's rail width

const SIDEBAR_WIDTH_MOBILE = 'min(20rem, 82vw)';
const SIDEBAR_WIDTH_ICON = '3.75rem'; // 60px collapsed
const SIDEBAR_KEYBOARD_SHORTCUT = 'b';

type SidebarContextProps = {
  state: 'expanded' | 'collapsed';
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
};

const SidebarContext = React.createContext<SidebarContextProps | null>(null);

function useSidebar() {
  const context = React.useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.');
  }

  return context;
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isMobile = useIsMobile();
  const [openMobile, setOpenMobile] = React.useState(false);

  // The sidebar's own state until the caller passes `open`, and the cookie
  // that keeps it between visits either way.
  const onOpenChange = React.useCallback(
    (openState: boolean) => {
      setOpenProp?.(openState);
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
    },
    [setOpenProp],
  );
  const [open, setOpen] = useControlled({
    value: openProp,
    defaultValue: defaultOpen,
    onChange: onOpenChange,
  });

  const toggleSidebar = React.useCallback(() => {
    return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open);
  }, [isMobile, setOpen, setOpenMobile]);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        toggleSidebar();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);

  const state = open ? 'expanded' : 'collapsed';

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
    }),
    [state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar],
  );

  return (
    <SidebarContext.Provider value={contextValue}>
      <div
        data-slot="sidebar-wrapper"
        style={
          {
            '--sidebar-width': SIDEBAR_WIDTH,
            '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
            '--sidebar-width-mobile': SIDEBAR_WIDTH_MOBILE,
            ...style,
          } as React.CSSProperties
        }
        // On a phone the open sidebar is a drawer that pushes the page aside:
        // the page slides right by the drawer's width with a rounded edge and
        // a shadow, its sliver still in view, and a tap on it closes the drawer.
        data-drawer={isMobile && openMobile ? 'open' : undefined}
        className={cn(
          'group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar',
          'max-md:transition-[translate,border-radius,box-shadow] max-md:duration-slow max-md:ease-out max-md:data-[drawer=open]:translate-x-(--sidebar-width-mobile) max-md:data-[drawer=open]:overflow-hidden max-md:data-[drawer=open]:rounded-l-[2rem] max-md:data-[drawer=open]:shadow-popover',
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

function Sidebar({
  side = 'left',
  variant = 'sidebar',
  collapsible = 'offcanvas',
  mobileTitle = 'Sidebar',
  mobileDescription = 'Displays the mobile sidebar.',
  className,
  children,
  dir,
  ...props
}: React.ComponentProps<'div'> & {
  side?: 'left' | 'right';
  variant?: 'sidebar' | 'floating' | 'inset';
  collapsible?: 'offcanvas' | 'icon' | 'none';
  /** The mobile sheet's screen-reader title; the product passes its own, translated. */
  mobileTitle?: string;
  /** The mobile sheet's screen-reader description. */
  mobileDescription?: string;
}) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar();

  if (collapsible === 'none') {
    return (
      <div
        data-slot="sidebar"
        className={cn(
          'flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground',
          className,
        )}
        {...props}
      >
        {children}
      </div>
    );
  }

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
        <SheetContent
          dir={dir}
          data-sidebar="sidebar"
          data-slot="sidebar"
          data-mobile="true"
          // A drawer rather than a sheet over a dimmed page: no scrim, no edge,
          // and it slides in whole beside the page `SidebarProvider` pushes.
          overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
          className="w-(--sidebar-width) border-none bg-sidebar p-0 data-[side=left]:w-(--sidebar-width) data-[side=right]:w-(--sidebar-width) text-sidebar-foreground shadow-none duration-slow ease-out data-ending-style:opacity-100 data-starting-style:opacity-100 data-[side=left]:data-ending-style:-translate-x-full data-[side=left]:data-starting-style:-translate-x-full [&>button]:hidden"
          style={
            {
              '--sidebar-width': SIDEBAR_WIDTH_MOBILE,
            } as React.CSSProperties
          }
          side={side}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{mobileTitle}</SheetTitle>
            <SheetDescription>{mobileDescription}</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <div
      className="group peer hidden text-sidebar-foreground md:block"
      data-state={state}
      data-collapsible={state === 'collapsed' ? collapsible : ''}
      data-variant={variant}
      data-side={side}
      data-slot="sidebar"
    >
      <div
        data-slot="sidebar-gap"
        className={cn(
          'relative w-(--sidebar-width) bg-transparent transition-[width] duration-base ease-standard',
          'group-data-[collapsible=offcanvas]:w-0',
          'group-data-[side=right]:rotate-180',
          variant === 'floating' || variant === 'inset'
            ? 'group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]'
            : 'group-data-[collapsible=icon]:w-(--sidebar-width-icon)',
        )}
      />
      <div
        data-slot="sidebar-container"
        data-side={side}
        className={cn(
          'fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-base ease-standard data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] data-[side=right]:right-0 data-[side=right]:group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)] md:flex',
          variant === 'floating' || variant === 'inset'
            ? 'p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]'
            : 'group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=left]:border-sidebar-border group-data-[side=right]:border-l group-data-[side=right]:border-sidebar-border',
          className,
        )}
        {...props}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className="glass-rail flex size-full flex-col text-sidebar-foreground group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:ring-1 group-data-[variant=floating]:ring-sidebar-border"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
  const { toggleSidebar } = useSidebar();

  return (
    <Button
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      variant="ghost"
      size="icon-sm"
      className={cn('text-fg-muted', className)}
      onClick={(event) => {
        onClick?.(event);
        toggleSidebar();
      }}
      {...props}
    >
      <PanelLeftIcon className="cn-rtl-flip" />
      <span className="sr-only">Toggle Sidebar</span>
    </Button>
  );
}

function SidebarRail({ className, ...props }: React.ComponentProps<'button'>) {
  const { toggleSidebar } = useSidebar();

  return (
    <button
      data-sidebar="rail"
      data-slot="sidebar-rail"
      aria-label="Toggle Sidebar"
      tabIndex={-1}
      onClick={toggleSidebar}
      title="Toggle Sidebar"
      className={cn(
        'absolute inset-y-0 z-20 hidden w-4 transition-all ease-linear group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:start-1/2 after:w-0.5 hover:after:bg-sidebar-border sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2',
        'in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize',
        '[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize',
        'group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full hover:group-data-[collapsible=offcanvas]:bg-sidebar',
        '[[data-side=left][data-collapsible=offcanvas]_&]:-right-2',
        '[[data-side=right][data-collapsible=offcanvas]_&]:-left-2',
        className,
      )}
      {...props}
    />
  );
}

function SidebarInset({ className, ...props }: React.ComponentProps<'main'>) {
  return (
    <main
      data-slot="sidebar-inset"
      className={cn(
        'relative flex w-full flex-1 flex-col bg-background md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-2xl md:peer-data-[variant=inset]:shadow-sm md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2',
        className,
      )}
      {...props}
    />
  );
}

function SidebarInput({ className, ...props }: React.ComponentProps<typeof Input>) {
  return (
    <Input
      data-slot="sidebar-input"
      data-sidebar="input"
      size="sm"
      className={cn('w-full bg-card shadow-none', className)}
      {...props}
    />
  );
}

/**
 * SidebarSearch — the 28px field (the ramp's `sm`) under the list header: the hover fill at
 * rest, a 6px radius, the search glyph, and a round clear button once
 * there is a query. Focus lifts it onto the card surface with the ring.
 * Controlled: the list it narrows reads the settled `value`.
 */
function SidebarSearch({
  value,
  onValueChange,
  clearLabel = 'Clear search',
  className,
  ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  clearLabel?: string;
}) {
  return (
    <div
      data-slot="sidebar-search"
      data-on={value ? '' : undefined}
      className={cn(
        'mx-3 mb-2 flex h-(--control-h-sm) items-center gap-2 rounded-nav bg-hover-surface pr-1.5 pl-2.5 text-fg-subtle transition-[background-color,box-shadow] duration-fast ease-standard focus-within:bg-card focus-within:ring-3 focus-within:ring-ring focus-within:outline-1 focus-within:outline-primary',
        className,
      )}
    >
      <SearchIcon className="size-3.5 shrink-0" aria-hidden />
      <input
        type="text"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-fg outline-none placeholder:text-fg-subtle"
        {...props}
      />
      {value ? (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => onValueChange('')}
          className="flex size-5 shrink-0 items-center justify-center rounded-pill text-fg-subtle transition-colors duration-fast hover:bg-hover-surface hover:text-fg"
        >
          <XIcon className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

/** Keeps a press on a control inside a sortable section's head from lifting the section. */
const stopPress = (event: React.PointerEvent) => event.stopPropagation();

/**
 * SidebarListHead — the line over a grouped list: the list's name as a muted
 * uppercase label, its count in mono, then any actions (New project, the
 * filter menu). Both of the console's lists open on one. A folded list can
 * leave a `summary` beside its label (a Bots heading's faces).
 */
function SidebarListHead({
  label,
  count,
  summary,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  label: React.ReactNode;
  count?: React.ReactNode;
  /** What stands for the list while it is folded (`BotFaces`), in the space between the label and the actions. */
  summary?: React.ReactNode;
  /** Icon buttons after the count. */
  children?: React.ReactNode;
}) {
  // Inside a `SortableSidebarSection` the head is the section's handle.
  const sortable = React.useContext(SidebarSectionHandle);
  return (
    <div
      data-slot="sidebar-list-head"
      className={cn(
        'flex items-center gap-2 px-3 pt-0.5 pb-1.5 [&_button]:rounded-nav',
        sortable && 'touch-none',
        className,
      )}
      {...props}
      {...sortable?.handle}
    >
      <span
        className={cn(
          'eyebrow min-w-0 font-normal tracking-[0.04em] text-fg-muted',
          summary ? 'shrink-0' : 'flex-1',
        )}
      >
        {label}
      </span>
      {summary ? <div className="flex min-w-0 flex-1">{summary}</div> : null}
      {count !== undefined ? (
        <span className="figures text-micro leading-(--leading-body) tracking-normal text-fg-muted">{count}</span>
      ) : null}
      {sortable && children ? (
        // A press on the head's actions never picks its section up.
        <span onPointerDown={stopPress} className="flex shrink-0 items-center gap-2">
          {children}
        </span>
      ) : (
        children
      )}
    </div>
  );
}

/**
 * SortableSidebarSection — one of a sidebar's sections (a `SidebarListHead`
 * and the list under it) that the reader can drag above or below the
 * others, in a `SortableGroup` that takes `sidebar-section`. Its
 * `SidebarListHead` is the handle: a press on the head past 5px, or Space on
 * its `SidebarFoldLabel`, picks the whole section up, while a click still
 * folds it and the head's actions never pick it up. Lists inside keep their
 * own drags. While it moves its place is the drop slot. Where the order is
 * kept is the app's.
 */
function SortableSidebarSection({
  id,
  label,
  disabled,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'id'> & {
  id: string;
  /** The section's name, for the lifted copy and what a screen reader hears. */
  label: string;
  disabled?: boolean;
}) {
  const { node, control } = useSortableControl({ id, data: { type: 'sidebar-section', label }, disabled });
  // Only the pointer lifts from the head: Space on the fold label (the
  // control) lifts from the keyboard, so no key the head's buttons see is
  // ever stopped, Escape and the console's shortcuts included.
  const { onPointerDown, onKeyDown: _keys, ref, style, className: slot, ...rest } = node;
  return (
    <SidebarSectionHandle.Provider value={{ handle: { onPointerDown }, control }}>
      <div
        ref={ref}
        style={style}
        data-slot="sortable-sidebar-section"
        className={cn(slot, 'flex touch-auto flex-col rounded-nav', className)}
        {...rest}
        {...props}
      >
        {children}
      </div>
    </SidebarSectionHandle.Provider>
  );
}

/**
 * SidebarProjectGroup — one project's block in the grouped list: its
 * `SidebarProjectHeader`, then its rows or its `SidebarEmptyRow`. It owns the
 * list's 12px inset, so a header and its rows line up in every sidebar.
 */
function SidebarProjectGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-project-group"
      className={cn('mt-1.5 flex flex-col px-3', className)}
      {...props}
    />
  );
}

type SortableControl = ReturnType<typeof useSortableControl>;

/** What a sortable group hands its header: the pointer and keys that pick it up, and the fold button as the control. */
const ProjectHandle = React.createContext<{
  handle: Pick<SortableControl['node'], 'onPointerDown' | 'onKeyDown'>;
  control: SortableControl['control'];
} | null>(null);

/**
 * The id a `SortableSidebarProjectGroup` sorts by, for its `SortableGroup`'s
 * `items`. A project's own id names the `SortableGroup` its sessions sit
 * in, and one drag has one namespace, so the group's item id is a
 * different one.
 */
function sortableProjectId(projectId: string): string {
  return `project:${projectId}`;
}

/**
 * SortableSidebarProjectGroup — a `SidebarProjectGroup` the reader can drag
 * up or down among the others, in a `SortableGroup` that takes `project`
 * and lists `sortableProjectId`s. Its `SidebarProjectHeader` is the handle:
 * a press on the header past 5px or Space on its fold button picks the
 * whole group up, while a click still folds it and the header's actions
 * never pick it up. Its rows stay their own sortables, so a session inside
 * still drags on its own. While it moves its place is the drop slot. Its
 * drag data carries the project's id as `projectId` and its `label`; where
 * the order is kept is the app's.
 */
function SortableSidebarProjectGroup({
  id,
  label,
  disabled,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'id'> & {
  /** The project's id. */
  id: string;
  label: string;
  disabled?: boolean;
}) {
  const { node, control } = useSortableControl({
    id: sortableProjectId(id),
    data: { type: 'project', label, projectId: id },
    disabled,
  });
  const { onPointerDown, onKeyDown, ref, style, className: slot, ...rest } = node;
  return (
    <ProjectHandle.Provider value={{ handle: { onPointerDown, onKeyDown }, control }}>
      <SidebarProjectGroup className={className} {...props}>
        {/* The slot is the group's own box inside the inset, and only the header takes the touch. */}
        <div ref={ref} style={style} className={cn(slot, 'flex touch-auto flex-col rounded-nav')} {...rest}>
          {children}
        </div>
      </SidebarProjectGroup>
    </ProjectHandle.Provider>
  );
}

/**
 * SidebarProjectHeader — a project's row in the grouped list: a chevron
 * that folds the group, the name, a mono count, and actions (new session,
 * project settings) that only appear on hover or focus. 28px on a 6px
 * radius, the hover wash across the whole row. `current` lifts the name to
 * full ink while a session inside the group is open.
 *
 * `tone="eyebrow"` is Employees' group: the name in 11px uppercase subtle
 * ink, as a label over its bots rather than a project to open. `marker` is
 * a glyph that stays at the row's end (a lock on the Built-in group, whose
 * bots cannot be moved or renamed), in place of actions it does not have.
 * `menuOpen` keeps the actions shown while a menu among them is open, the
 * pointer gone to it.
 */
function SidebarProjectHeader({
  name,
  count,
  tone = 'project',
  marker,
  open = true,
  onOpenChange,
  current,
  actions,
  menuOpen,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  name: React.ReactNode;
  count?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  current?: boolean;
  tone?: 'project' | 'eyebrow';
  /** A glyph that stays visible at the row's end, with its reason as its title. */
  marker?: React.ReactNode;
  /** Icon buttons, 22px, shown on hover. */
  actions?: React.ReactNode;
  menuOpen?: boolean;
}) {
  // Inside a `SortableSidebarProjectGroup` the header is the group's handle.
  const sortable = React.useContext(ProjectHandle);
  return (
    <div
      data-slot="sidebar-project-header"
      data-open={open}
      data-current={current || undefined}
      data-tone={tone}
      data-menu-open={menuOpen || undefined}
      className={cn(
        'group/project relative mb-1.5 flex h-7 items-center gap-0.5 rounded-nav pr-1 pl-2.5 transition-colors duration-fast hover:bg-hover-surface',
        sortable && 'touch-none',
        className,
      )}
      {...props}
      {...sortable?.handle}
    >
      <button
        type="button"
        {...sortable?.control}
        aria-expanded={open}
        onClick={() => onOpenChange?.(!open)}
        className={cn(
          'flex h-full min-w-0 flex-1 items-center gap-1.5 text-left font-medium text-sidebar-muted outline-none transition-colors duration-fast hover:text-fg group-data-current/project:text-fg focus-visible:text-fg',
          tone === 'eyebrow'
            ? 'gap-1 text-[11px] tracking-[0.02em] text-fg-subtle uppercase'
            : 'text-[12.5px] tracking-[-0.006em]',
        )}
      >
        <ChevronDownIcon
          className={cn(
            'size-3.25 shrink-0 transition-transform duration-base ease-standard',
            !open && '-rotate-90',
          )}
          aria-hidden
        />
        <span className="truncate">{name}</span>
        {count !== undefined ? (
          <span className="figures ml-0.5 text-[11px] font-normal tracking-normal text-fg-subtle">{count}</span>
        ) : null}
      </button>
      {marker ? (
        <span className="flex shrink-0 pr-1 text-fg-subtle [&_svg:not([class*=size-])]:size-3.25">{marker}</span>
      ) : null}
      {actions ? (
        <span
          {...(sortable ? dragIgnore : {})}
          className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-fast group-hover/project:opacity-100 group-focus-within/project:opacity-100 group-data-menu-open/project:opacity-100 [&_button]:size-[22px] [&_button]:rounded-nav [&_button]:text-sidebar-muted [&_button:hover]:text-fg [&_svg:not([class*=size-])]:size-3.5">
          {actions}
        </span>
      ) : null}
    </div>
  );
}

/** The one-line note inside an empty group: "No sessions yet. Start one". */
function SidebarEmptyRow({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="sidebar-empty-row"
      className={cn(
        'mx-3.5 mt-0.5 mb-2 ml-8 text-xs leading-snug text-fg-subtle [&_a]:text-link [&_button]:text-link',
        className,
      )}
      {...props}
    />
  );
}

/**
 * SidebarEmptyCard — a list with nothing of the reader's own yet (Employees
 * before the first bot): on the hover wash at the 10px radius, the title at
 * 13.5px medium, a line on what will appear and how, and the one action that
 * starts it. Built-in rows can still list under it. It sits on the list's
 * 12px column, the inset `SidebarProjectGroup` gives the groups under it.
 */
function SidebarEmptyCard({
  title,
  action,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & { title: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div
      data-slot="sidebar-empty-card"
      className={cn('mx-3 mt-2 flex flex-col gap-2 rounded-md bg-hover-surface p-3.5', className)}
      {...props}
    >
      <span className="text-[13.5px] font-medium text-fg">{title}</span>
      {children ? <span className="text-[12.5px] leading-[1.45] text-pretty text-fg-muted">{children}</span> : null}
      {action ? <span className="mt-0.5 flex">{action}</span> : null}
    </div>
  );
}

function SidebarHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn('flex flex-col gap-2 px-3 pt-3.5 pb-2', className)}
      {...props}
    />
  );
}

function SidebarFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn('mt-auto flex flex-col gap-2 border-t border-sidebar-border px-3 py-2.5', className)}
      {...props}
    />
  );
}

function SidebarSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="sidebar-separator"
      data-sidebar="separator"
      className={cn('mx-2 w-auto bg-sidebar-border', className)}
      {...props}
    />
  );
}

function SidebarContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn(
        'no-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden',
        className,
      )}
      {...props}
    />
  );
}

function SidebarGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn('relative flex w-full min-w-0 flex-col px-3 py-0', className)}
      {...props}
    />
  );
}

function SidebarGroupLabel({
  className,
  render,
  ...props
}: useRender.ComponentProps<'div'> & React.ComponentProps<'div'>) {
  return useRender({
    defaultTagName: 'div',
    props: mergeProps<'div'>(
      {
        className: cn(
          'flex h-[26px] shrink-0 items-center gap-2 px-2.5 text-micro font-medium tracking-wide uppercase text-sidebar-muted outline-hidden transition-[margin,opacity] duration-base ease-standard group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0 [&>svg]:size-4 [&>svg]:shrink-0 *:[[data-slot=sidebar-group-count]]:ml-auto',
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: 'sidebar-group-label',
      sidebar: 'group-label',
    },
  });
}

/** The mono count beside a group label ("SESSIONS 9"). */
function SidebarGroupCount({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="sidebar-group-count"
      className={cn('figures text-[11px] normal-case tracking-normal text-sidebar-muted', className)}
      {...props}
    />
  );
}

function SidebarGroupAction({
  className,
  render,
  ...props
}: useRender.ComponentProps<'button'> & React.ComponentProps<'button'>) {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        className: cn(
          'absolute top-px right-3 flex size-6 items-center justify-center rounded-sm p-0 text-fg-subtle outline-hidden transition-colors duration-fast group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 hover:bg-hover-surface hover:text-fg aria-expanded:bg-active-surface aria-expanded:text-fg data-dirty:bg-active-surface data-dirty:text-fg md:after:hidden [&>svg]:size-3.5 [&>svg]:shrink-0',
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: 'sidebar-group-action',
      sidebar: 'group-action',
    },
  });
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn('w-full text-sm', className)}
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn('flex w-full min-w-0 flex-col gap-px', className)}
      {...props}
    />
  );
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  );
}

const sidebarMenuButtonVariants = cva(
  'peer/menu-button group/menu-button flex w-full items-center gap-2.5 overflow-hidden rounded-nav px-2.5 text-left text-operate text-sidebar-foreground outline-hidden transition-[width,height,padding,background-color,color] duration-instant group-has-data-[sidebar=menu-action]/menu-item:pr-8 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! hover:bg-sidebar-item-hover disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 data-open:bg-sidebar-item-hover data-active:bg-sidebar-item-active data-active:font-medium [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-sidebar-muted data-active:[&_svg]:text-fg [&>span:last-child]:truncate focus-visible:outline-2 focus-visible:outline-ring',
  {
    variants: {
      variant: {
        default: '',
        outline: 'border border-sidebar-border bg-background hover:bg-sidebar-item-hover',
      },
      size: {
        default: 'h-8',
        sm: 'h-[30px] text-sm',
        lg: 'h-12 px-2 group-data-[collapsible=icon]:p-0!',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function SidebarMenuButton({
  render,
  isActive = false,
  variant = 'default',
  size = 'default',
  tooltip,
  className,
  ...props
}: useRender.ComponentProps<'button'> &
  React.ComponentProps<'button'> & {
    isActive?: boolean;
    tooltip?: string | React.ComponentProps<typeof TooltipContent>;
  } & VariantProps<typeof sidebarMenuButtonVariants>) {
  const { isMobile, state } = useSidebar();
  const comp = useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        className: cn(sidebarMenuButtonVariants({ variant, size }), className),
      },
      props,
    ),
    render: !tooltip ? render : <TooltipTrigger render={render} />,
    state: {
      slot: 'sidebar-menu-button',
      sidebar: 'menu-button',
      size,
      active: isActive,
    },
  });

  if (!tooltip) {
    return comp;
  }

  if (typeof tooltip === 'string') {
    tooltip = {
      children: tooltip,
    };
  }

  return (
    <Tooltip>
      {comp}
      <TooltipContent
        side="right"
        align="center"
        hidden={state !== 'collapsed' || isMobile}
        {...tooltip}
      />
    </Tooltip>
  );
}

function SidebarMenuAction({
  className,
  render,
  showOnHover = false,
  ...props
}: useRender.ComponentProps<'button'> &
  React.ComponentProps<'button'> & {
    showOnHover?: boolean;
  }) {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        className: cn(
          'absolute top-1.5 right-1 flex aspect-square w-5 items-center justify-center rounded-nav p-0 text-sidebar-foreground ring-sidebar-ring outline-hidden transition-transform group-data-[collapsible=icon]:hidden peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[size=default]/menu-button:top-2 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 after:absolute after:-inset-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0',
          showOnHover &&
            'group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground aria-expanded:opacity-100 md:opacity-0',
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: 'sidebar-menu-action',
      sidebar: 'menu-action',
    },
  });
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-menu-badge"
      data-sidebar="menu-badge"
      className={cn(
        'pointer-events-none absolute right-2.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-accent-blue px-1.5 text-xs font-medium text-white tabular-nums select-none group-data-[collapsible=icon]:hidden peer-data-[size=default]/menu-button:top-2 peer-data-[size=lg]/menu-button:top-4 peer-data-[size=sm]/menu-button:top-2',
        className,
      )}
      {...props}
    />
  );
}

function SidebarMenuSub({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      className={cn(
        'mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border px-2.5 py-0.5 group-data-[collapsible=icon]:hidden',
        className,
      )}
      {...props}
    />
  );
}

function SidebarMenuSubItem({ className, ...props }: React.ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-sub-item"
      data-sidebar="menu-sub-item"
      className={cn('group/menu-sub-item relative', className)}
      {...props}
    />
  );
}

function SidebarMenuSubButton({
  render,
  size = 'md',
  isActive = false,
  className,
  ...props
}: useRender.ComponentProps<'a'> &
  React.ComponentProps<'a'> & {
    size?: 'sm' | 'md';
    isActive?: boolean;
  }) {
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      {
        className: cn(
          'flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-nav px-3 text-sidebar-foreground ring-sidebar-ring outline-hidden group-data-[collapsible=icon]:hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[size=md]:text-sm data-[size=sm]:text-xs data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-sidebar-accent-foreground',
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: 'sidebar-menu-sub-button',
      sidebar: 'menu-sub-button',
      size,
      active: isActive,
    },
  });
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupCount,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarEmptyCard,
  SidebarEmptyRow,
  SidebarListHead,
  SidebarProjectGroup,
  SidebarProjectHeader,
  SortableSidebarProjectGroup,
  SortableSidebarSection,
  sortableProjectId,
  SidebarRail,
  SidebarSearch,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
};
