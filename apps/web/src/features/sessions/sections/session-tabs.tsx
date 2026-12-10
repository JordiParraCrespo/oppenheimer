import {
  ChatTab,
  ChatTabSkeleton,
  ChatTabStrip,
  DragProvider,
  DropdownMenu,
  Popover,
  PopoverContent,
  SortableChatTab,
  SortableGroup,
  useSortableGroups,
} from '@oppenheimer/design-system-web';
import { PlusIcon } from '@oppenheimer/design-system-web/icons';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { ErrorAlert, useDragLabels } from '@oppenheimer/frontend-web';
import { Link, useNavigate } from '@tanstack/react-router';
import { Fragment, lazy, type ReactNode, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useConsoleDialog } from '@/lib/console';
import type { SessionMenuPane } from '../components/session-menu-content';
import { SessionTabMenu } from '../components/session-tab-menu';
import { useDrawnTabs } from '../hooks/use-drawn-tabs';
import { useNewSessionTab } from '../hooks/use-new-session-tab';
import {
  type CloseTabs,
  type OpenTab,
  openTabKey,
  openTabOf,
  tabAfterClosingMany,
  tabsToClose,
} from '../lib/open-tabs';
import { type TabMenuPoint, tabMenuAnchor } from '../lib/tab-menu-point';
import { SessionOpenTab } from './session-open-tab';
import { SessionTabSessionMenu } from './session-tab-session-menu';
import { ShownSessionTab } from './shown-session-tab';

/** Loads when first opened, as the sidebar's does: the strip is on every session page. */
const DeleteSessionDialog = lazy(() =>
  import('../dialogs/delete-session').then((module) => ({ default: module.DeleteSessionDialog })),
);

/** The `SortableGroup` the open tabs sit in. */
const TABS_GROUP = 'tabs';

/**
 * The tabs over Sessions: every session and bot this device has open, the
 * page on screen among them, then New session. Opening one is arriving on
 * its page, from the sidebar or anywhere else; closing the one on screen
 * goes to its neighbour, the way a browser does, and closing the last goes
 * to New session.
 *
 * The reader drags a tab into another place (a click still opens it, a drag
 * starts past 5px), and the strip keeps that order on this device with the
 * tabs themselves (`useOpenTabs`), so it outlives the page.
 *
 * A right-click on a tab opens its menu, a browser's closes (`SessionTabMenu`):
 * when the page on screen closes with them, the tab the menu was opened on
 * is shown if it stays, else its neighbour, else New session. A session's
 * tab adds what its sidebar row's menu offers (`SessionTabSessionMenu`); its
 * delete dialog is the strip's, since it outlives the menu, and a write that
 * fails says so where the menu stood.
 *
 * New session keeps the strip, the tabs open as they were, and ends it with
 * a New session tab of its own, which stays open, unlit, when the reader
 * steps onto another tab, so the strip never reflows between them
 * (`useNewSessionTab`). The plus that leads there steps aside while the tab
 * is open, its room kept so the tabs keep their width when the session is
 * created; the tab shuts with its close, or once its session is created,
 * whose tab then lands where it stood.
 *
 * A tab whose session or bot is gone (deleted here or on another device)
 * is left off once the list it belongs to has answered without it; until a
 * list answers, its tabs hold their places as placeholders, so the strip
 * does not reflow when it lands; the page
 * on screen keeps its tab whatever the lists say, drawn from the session
 * itself (`ShownSessionTab`): one deleted and opened from an old link, one
 * just created, or any while the list loads or has failed. A bot's tab is
 * drawn by the route (`bot`): it is the bots feature's.
 */
export function SessionTabs({
  shown,
  bot,
}: {
  /** The page on screen; null on New session, whose tab is kept apart (`useNewSessionTab`). */
  shown: OpenTab | null;
  bot: (botId: string, tab: { active: boolean; onClose: () => void }) => ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const shownKey = shown ? openTabKey(shown) : null;
  const { drawn, sessions, close: closeTab, reorder } = useDrawnTabs(shownKey);
  const order = drawn.map((one) => one.key);
  const newTab = useNewSessionTab(shown === null);
  const dragLabels = useDragLabels();
  const drag = useSortableGroups(
    { [TABS_GROUP]: order },
    () => {},
    (_move, next) => reorder(next[TABS_GROUP] ?? []),
  );

  // The point stays after the menu shuts, so it fades out where it stood.
  const [menu, setMenu] = useState<{ key: string; at: TabMenuPoint; open: boolean } | null>(null);
  const menuIndex = menu ? order.indexOf(menu.key) : -1;
  const menuTab = menu ? openTabOf(menu.key) : null;
  const dialogs = useConsoleDialog();
  const [deleting, setDeleting] = useState<SessionEntity | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [menuPane, setMenuPane] = useState<SessionMenuPane>('root');
  // One menu for the strip, mounted throughout: swapping the root as a menu
  // opens shuts it at once.
  const dismissMenu = () => {
    setMenu((current) => current && { ...current, open: false });
    setMenuPane('root');
  };
  const closeFromMenu = (which: CloseTabs) => {
    if (menu) close(menu.key, which);
  };

  const close = (key: string, which: CloseTabs = 'this') => {
    const closed = tabsToClose(order, key, which);
    const next = tabAfterClosingMany(order, shownKey, key, closed);
    closeTab(closed);
    if (next !== shownKey) goTo(next);
  };

  // Closing New session on screen goes to the tab before it, the strip's last.
  const closeNew = () => {
    newTab.close();
    const last = order.at(-1);
    if (shown === null && last) goTo(last);
  };

  const goTo = (key: string | null) => {
    const tab = key ? openTabOf(key) : null;
    if (!tab) void navigate({ to: '/sessions/new' });
    else if (tab.kind === 'session') {
      void navigate({ to: '/sessions/$sessionId', params: { sessionId: tab.id } });
    } else void navigate({ to: '/sessions/bots/$botId', params: { botId: tab.id } });
  };

  const tabOf = ({ key, tab }: (typeof drawn)[number]) =>
    tab.kind === 'session' ? (
      sessionTab(key, tab.id)
    ) : (
      <Fragment key={key}>
        {bot(tab.id, { active: key === shownKey, onClose: () => close(key) })}
      </Fragment>
    );

  const sessionTab = (key: string, id: string) => {
    if (key === shownKey) {
      return <ShownSessionTab key={key} sessionId={id} onClose={() => close(key)} />;
    }
    const session = sessions?.get(id);
    return session ? (
      <SessionOpenTab key={key} session={session} active={false} onClose={() => close(key)} />
    ) : (
      // The list has not answered yet: the tab holds its place.
      <ChatTabSkeleton key={key} />
    );
  };

  return (
    <ChatTabStrip
      navigation
      label={t('sessions.tabs.label')}
      onNew={newTab.open ? undefined : () => void navigate({ to: '/sessions/new' })}
      newLabel={t('sessions.tabs.new')}
    >
      <DragProvider
        {...drag}
        labels={dragLabels}
        overlay={(active) => {
          const one = drawn.find(({ key }) => key === active.id);
          return one ? tabOf(one) : null;
        }}
      >
        {/* The group draws no box: the tabs stay the strip's own children for its spacing and hairlines. */}
        <SortableGroup
          id={TABS_GROUP}
          items={order}
          orientation="horizontal"
          accepts={['chat-tab']}
          className="contents"
        >
          {drawn.map((one) => (
            <SortableChatTab
              key={one.key}
              id={one.key}
              onContextMenu={(event) => {
                event.preventDefault();
                // Every menu opens on its first pane, whichever way the last one shut.
                setMenuPane('root');
                setMenu({ key: one.key, at: { x: event.clientX, y: event.clientY }, open: true });
              }}
            >
              {tabOf(one)}
            </SortableChatTab>
          ))}
        </SortableGroup>
      </DragProvider>
      <DropdownMenu
        open={menu?.open === true && menuIndex >= 0}
        onOpenChange={(next) => {
          if (!next) dismissMenu();
        }}
      >
        {menuTab?.kind === 'session' ? (
          <SessionTabSessionMenu
            sessionId={menuTab.id}
            open={menu?.open === true}
            pane={menuPane}
            onPaneChange={setMenuPane}
            at={menu?.at ?? null}
            index={menuIndex}
            count={order.length}
            onClose={closeFromMenu}
            onDismiss={dismissMenu}
            onShare={(target) => dialogs.open({ kind: 'share-session', sessionId: target.id })}
            onDelete={setDeleting}
            onWrite={setFailure}
          />
        ) : (
          <SessionTabMenu
            at={menu?.at ?? null}
            index={menuIndex}
            count={order.length}
            onClose={closeFromMenu}
          />
        )}
      </DropdownMenu>
      <Popover
        open={failure !== null}
        onOpenChange={(next) => {
          if (!next) setFailure(null);
        }}
      >
        <PopoverContent
          anchor={tabMenuAnchor(menu?.at ?? null)}
          sideOffset={2}
          className="w-80 p-2"
        >
          <ErrorAlert
            error={failure}
            fallback={t('sessions.sidebar.writeFailed')}
            onDismiss={() => setFailure(null)}
          />
        </PopoverContent>
      </Popover>
      <Suspense fallback={null}>
        {deleting ? (
          <DeleteSessionDialog session={deleting} onClose={() => setDeleting(null)} />
        ) : null}
      </Suspense>
      {newTab.open ? (
        <>
          <ChatTab
            active={shown === null}
            icon={<PlusIcon />}
            render={<Link to="/sessions/new" search={true} />}
            // The last page left: New session is where closing every other tab goes, so it has no close of its own.
            onClose={order.length > 0 ? closeNew : undefined}
            closeLabel={t('sessions.tabs.close', { name: t('sessions.tabs.new') })}
          >
            {t('sessions.tabs.new')}
          </ChatTab>
          {/* The plus's room, kept while it steps aside, so no tab narrows when the session is created. */}
          <span aria-hidden className="ml-0.5 size-(--control-h-sm) shrink-0" />
        </>
      ) : null}
    </ChatTabStrip>
  );
}
