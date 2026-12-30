import {
  ChatHeader,
  cn,
  IconButton,
  type IconButtonProps,
  useSidebar,
} from '@oppenheimer/design-system-web';
import { PanelLeft } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PaneBar } from './pane-bar';

const FLOATING =
  'max-md:size-(--control-h-lg) max-md:bg-popover max-md:text-fg max-md:shadow-popover max-md:hover:bg-popover max-md:[&_svg:not([class*=size-])]:size-[18px]';

/**
 * The quiet panel glyph that folds the sidebar away and back (⌘B does the
 * same). The shell leads every console page's bar with it; a screen that
 * draws a toolbar of its own (`staticData.bar: 'own'`, a pull request's)
 * leads that toolbar with it. A bot's chat has no bar: it stands in a corner
 * over the messages (`variant="floating"`).
 */
export function SidebarToggle({
  className,
  variant = 'quiet',
  size = 'sm',
}: Pick<IconButtonProps, 'variant' | 'size'> & { className?: string }) {
  const { t } = useTranslation();
  const { toggleSidebar } = useSidebar();
  return (
    <IconButton
      variant={variant}
      size={size}
      // Over an image a screen lays under the whole pane it stands on a frosted chip.
      data-pane-chrome
      className={className}
      aria-label={t('nav.toggleSidebar')}
      onClick={toggleSidebar}
    >
      <PanelLeft />
    </IconButton>
  );
}

/**
 * The toggle a page on its own ground leads with: on a phone a 42px round
 * button on the popover surface with its shadow, the one way to the area's
 * list, so it reads as a button at thumb size rather than a glyph in the
 * corner. From 768px it is the quiet glyph like everywhere else.
 */
export function FloatingSidebarToggle() {
  return <SidebarToggle className={FLOATING} />;
}

/** The terminal's ground with a hairline under it (`tone="ground"`), the bar a session stands under. */
const GROUND_BAR = 'border-b border-border-subtle bg-term-bg';

/**
 * A bar of tabs (`tone="chrome"`): 45px (`--tab-bar-h`), on the terminal's
 * ground (`--term-bg`, grey in dark, never the canvas's black) wherever it is
 * drawn, a session, a bot's chat or New session, with a hairline at its foot,
 * so it keeps its colour when a session is created. Its end keeps the room
 * of the widest controls any page puts there (`--tab-bar-end`), drawn or
 * not yet, so the tabs keep their widths from page to page. The shown tab's card is
 * a step up from that ground (`--card-active`), so it stands out on it. A tab stands on the medium rung
 * (the small one is pointed there on each tab, so its caller says nothing);
 * every other control in the bar, the toggles, +, Share and the menus, stays
 * on the small rung with its small glyph, quieter than the tabs.
 */
const TAB_BAR = `h-(--tab-bar-h) ${GROUND_BAR} [--chat-tab-ground:var(--term-bg)] [--chat-tab-lit:var(--card-active)] [&_[data-slot=chat-tab]]:[--control-h-sm:var(--control-h-md)] [&_[data-slot=chat-header-end]]:min-w-(--tab-bar-end) [&_[data-slot=chat-header-end]]:empty:flex`;

/**
 * The page bar with something in its slots, for a route that declares
 * `staticData.bar: 'own'` (a session): the sidebar toggle, then
 * `leading`, `title` and its `meta` in the free width, the run
 * `status`, the view `tabs` and the `actions` on the right. A page with
 * nothing to put there renders none: the shell draws the toggle alone.
 *
 * It renders into the shell's slot above the page (`PaneBar`), so it stays put
 * while the page scrolls, at the pane's full width.
 */
export function PageBar({
  leading,
  title,
  meta,
  status,
  tabs,
  actions,
  tone = 'page',
  className,
}: {
  leading?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  /** The run state: a pulsing `StatusDot` and its word. */
  status?: ReactNode;
  tabs?: ReactNode;
  actions?: ReactNode;
  /**
   * `chrome`: the bar is a strip of open tabs (`ChatTabStrip`) at the tab
   * bar's height (`--tab-bar-h`), on the terminal's ground (`TAB_BAR`).
   * `ground`: the page bar on the terminal's ground with its hairline
   * (`GROUND_BAR`), over a session without tabs, or a
   * bot's chat that could not be read.
   */
  tone?: 'page' | 'chrome' | 'ground';
  /** The bar's ground and edge, when the page under it is not the shell's (a session's terminal). */
  className?: string;
}) {
  return (
    <PaneBar>
      <ChatHeader
        leading={
          <>
            {/* On the page's own ground it floats on a phone as the shell's does; over tabs or the terminal it stays quiet. */}
            {tone === 'page' ? <FloatingSidebarToggle /> : <SidebarToggle />}
            {leading}
          </>
        }
        title={title}
        meta={meta}
        status={status}
        tabs={tabs}
        actions={actions}
        className={cn(tone === 'chrome' && TAB_BAR, tone === 'ground' && GROUND_BAR, className)}
      />
    </PaneBar>
  );
}
