import {
  cn,
  DropOutline,
  RAIL_BAR_CLEARANCE,
  SidebarInset,
  SidebarProvider,
  useFileDrag,
} from '@oppenheimer/design-system-web';
import { useMatches } from '@tanstack/react-router';
import { type ReactNode, useRef, useState } from 'react';
import { useApplyUserSettings } from '../../i18n';
import { PaneBarContext, type PaneDrop, PaneDropContext } from '../hooks/use-pane';
import { type ShellConfig, ShellProvider } from '../hooks/use-shell';
import {
  resolveContentPane,
  screenHasNoSidebar,
  screenHidesTabBar,
  screenOwnsBar,
  screenOwnsBarOnPhone,
} from '../lib/pane';
import { AppSidebar } from './app-sidebar';
import { CommandPalette } from './command-palette';
import { FloatingSidebarToggle } from './page-bar';
import { PageFrame } from './page-frame';
import { TopBar } from './top-bar';

/**
 * While a screen lays an image under the pane (`data-pane-backdrop`), the page
 * bar's toggle and each control marked `data-pane-chrome` stand on a chip like
 * New session's project chip: the pane's ground, translucent and frosted, on
 * the 10px control radius, so a quiet icon reads over any photo.
 */
const PANE_BAR_CHIP =
  'group-has-data-pane-backdrop/pane:*:rounded-sm group-has-data-pane-backdrop/pane:*:bg-canvas-recessed/60 group-has-data-pane-backdrop/pane:*:text-fg group-has-data-pane-backdrop/pane:*:backdrop-blur-md';
const PANE_CHROME_CHIP =
  '[&:has([data-pane-backdrop])_[data-pane-chrome]]:rounded-sm [&:has([data-pane-backdrop])_[data-pane-chrome]]:bg-canvas-recessed/60 [&:has([data-pane-backdrop])_[data-pane-chrome]]:text-fg [&:has([data-pane-backdrop])_[data-pane-chrome]]:backdrop-blur-md';

/**
 * The authenticated chrome: sidebar, an optional 56px bar, ⌘K, and a content
 * column the route decides the shape of (`lib/pane.ts`): the page frame at
 * the measure it names, or the bare pane for a screen that owns it. An app's `_authenticated` route
 * decides who gets in and what the shell shows (its nav or its own sidebar
 * body, its brand row, its account-menu links), then mounts this around its
 * `Outlet`.
 *
 * The bar and the palette are the full chrome, and an app says whether it
 * wears them with `chrome` (`use-shell.ts` says why the console does not).
 */
export function AppShell({ children, ...config }: ShellConfig & { children: ReactNode }) {
  const chrome = config.chrome ?? true;
  const [commandOpen, setCommandOpen] = useState(false);
  useApplyUserSettings();
  const pane = useMatches({ select: resolveContentPane });
  const ownBar = useMatches({ select: screenOwnsBar });
  const ownBarOnPhone = useMatches({ select: screenOwnsBarOnPhone });
  const noSidebar = useMatches({ select: screenHasNoSidebar });
  const noTabBar = useMatches({ select: screenHidesTabBar });
  const [bar, setBar] = useState<HTMLElement | null>(null);
  // The pane takes a screen's drops (`usePaneDrop`) and draws their outline on
  // its own edge. One object for the shell's life, so a screen's registration
  // never re-renders the shell.
  const [takesFiles, setTakesFiles] = useState(false);
  const paneFiles = useRef<((files: File[]) => void) | null>(null);
  const [drop] = useState<PaneDrop>(() => ({
    setFiles: (onFiles) => {
      paneFiles.current = onFiles;
    },
    setTakesFiles,
  }));
  const dragging = useFileDrag('window', {
    onFiles: (files) => paneFiles.current?.(files),
    disabled: !takesFiles,
  });

  return (
    <ShellProvider value={config}>
      <SidebarProvider className="h-svh min-h-0">
        {/* A screen that hides the tab bar (a session) keeps the rail from
            768px, where it is the column; on a phone the screen gets its room. */}
        <div className={cn('contents', noTabBar && 'max-md:hidden')}>{config.rail}</div>
        {/* A screen without a sidebar still has the phone's menu (`menu`). */}
        {noSidebar ? config.menu ? <AppSidebar menuOnly /> : null : <AppSidebar />}
        {/* On a phone the rail is a tab bar floating at the bottom (`Rail`),
            so the column keeps clear of it, on the pane's grey so the room it
            keeps reads as the page running on under the bar. */}
        <SidebarInset
          className={cn(
            'flex min-h-0 min-w-0 flex-col',
            config.rail && !noTabBar
              ? cn(RAIL_BAR_CLEARANCE, 'max-md:bg-canvas-recessed')
              : undefined,
            config.rail && noTabBar ? 'max-md:pb-[env(safe-area-inset-bottom)]' : undefined,
          )}
        >
          {chrome ? <TopBar onSearch={() => setCommandOpen(true)} /> : null}
          {/* The pane: the console's one painter of the ground, and a flex
              column that never scrolls itself. Its bar slot holds the bar
              every page opens with, the sidebar toggle, unless the route
              says the screen draws its own there (`PaneBar`, `PageBar`); a page scrolls inside its frame;
              a `full` screen — whose content *is* the viewport, the session
              terminal — fills the height with `flex-1` instead of guessing at
              a viewport calculation; and a drop's outline is drawn on its
              edge. It is its own stacking context (`isolate`), so a screen
              can lay an image under all of it at `-z-10` (New session's
              backdrop) without going under the pane's grey. While one is
              there (`data-pane-backdrop`), the bar's toggle and any control
              a screen marks `data-pane-chrome` stand on a frosted chip, so
              they read over any image. */}
          <main
            className={cn(
              'group/pane relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-canvas-recessed',
              PANE_CHROME_CHIP,
            )}
          >
            {ownBar ? null : (
              // On the pane's own grey, not a surface: the bar reads as the
              // page's top edge rather than a strip above it. A session draws
              // its own bar, on its terminal's ground.
              <header
                data-slot="page-bar"
                className={cn(
                  'flex h-12 shrink-0 items-center pl-3.5 max-md:h-16 max-md:pl-4',
                  ownBarOnPhone && 'max-md:hidden',
                  PANE_BAR_CHIP,
                )}
              >
                <FloatingSidebarToggle />
              </header>
            )}
            <div ref={setBar} className="shrink-0 empty:hidden" />
            <PaneBarContext value={bar}>
              <PaneDropContext value={drop}>
                {pane === 'full' ? (
                  <div className="flex min-h-0 w-full flex-1 flex-col">{children}</div>
                ) : (
                  <PageFrame size={pane}>{children}</PageFrame>
                )}
              </PaneDropContext>
            </PaneBarContext>
            {dragging ? <DropOutline /> : null}
          </main>
        </SidebarInset>
        {chrome ? <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} /> : null}
      </SidebarProvider>
    </ShellProvider>
  );
}
