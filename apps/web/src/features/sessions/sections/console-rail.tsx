import {
  DragProvider,
  Rail,
  RailItem,
  RailMark,
  SortableGroup,
  SortableRailItem,
  useIsMobile,
  useNow,
} from '@oppenheimer/design-system-web';
import {
  useAnyBotNeedsInput,
  useInboxCount,
  useSessions,
  useTaskCounts,
} from '@oppenheimer/frontend-consumer/react';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { todayIn, useDragLabels } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type ConsoleList, useConsoleList } from '@/lib/console';
import { RAIL_GROUP, useRailOrder } from '../hooks/use-rail-order';
import type { RailItemId } from '../lib/rail-landing';
import { PHONE_TABS, type RailEntry, railEntry, railItemShown } from '../lib/rail-order';

/**
 * The console's rail, switching the sidebar between its lists. The current
 * one is `useConsoleList`'s answer, the same the shell picks the sidebar by.
 * A section rather than kit because the counts are product reads: the
 * sessions the sidebar already subscribes to, Plan's open tasks, the board's
 * own read, and the Inbox's, what needs you, with the dot while anything
 * does. The Inbox is left out while its flag is off.
 *
 * The reader drags the items into their own order, as the design's rail
 * does; a press still opens the list, and the order is kept on this device
 * (`useRailOrder`). The rail is the console's only drag surface outside a
 * page, so it carries its own `DragProvider`.
 *
 * On a phone the rail is the floating tab bar, and it holds four, always in
 * the same place: Inbox, Plan, Sessions, Employees (`PHONE_TABS`). Nothing
 * drags there; the rest are the menu at the head of the sidebar drawer
 * (`ConsoleMenu`). Both bars draw an item from the same props (`itemProps`)
 * and show it by the same rule (`railItemShown`).
 */
export function ConsoleRail() {
  const { t } = useTranslation();
  const { data: sessionCount } = useSessions({ select: (rows) => rows.length });
  // A minute tick: a snooze that ends brings its item back into the count, and
  // the day the task counts are asked for turns at midnight.
  const now = useNow(60_000);
  const { data: openTasks } = useTaskCounts({}, todayIn(now), {
    select: (counts) => counts.open,
  });
  const botsNeedYou = useAnyBotNeedsInput();
  const list = useConsoleList();
  const dragLabels = useDragLabels();
  const { order, handlers } = useRailOrder();
  const inboxOn = useFeatureFlag('inbox');
  const needsYou = useInboxCount(now);
  const counts: Partial<Record<RailItemId, ReactNode>> = {
    inbox: needsYou,
    sessions: sessionCount,
    plan: openTasks,
  };
  const attentions: Partial<Record<RailItemId, boolean>> = {
    inbox: Boolean(needsYou),
    bots: botsNeedYou,
  };
  const phone = useIsMobile();
  const flags = { inboxOn };
  const itemProps = (entry: RailEntry) => {
    const lists: readonly ConsoleList[] = entry.lists;
    return {
      label: t(entry.labelKey),
      shortLabel: t(entry.shortLabelKey),
      count: counts[entry.id],
      attention: attentions[entry.id],
      active: lists.includes(list),
      render: <Link to={entry.to} />,
      children: <entry.Icon />,
    };
  };

  if (phone) {
    return (
      <Rail aria-label={t('nav.primaryNavigation')}>
        {PHONE_TABS.map((entry) =>
          railItemShown(entry.id, flags) ? <RailItem key={entry.id} {...itemProps(entry)} /> : null,
        )}
      </Rail>
    );
  }

  return (
    <Rail aria-label={t('nav.primaryNavigation')}>
      <RailMark label={t('nav.home')} render={<Link to="/" />} />
      <DragProvider
        {...handlers}
        labels={dragLabels}
        overlay={(active) => {
          const entry = railEntry(active.id);
          return entry ? (
            <RailItem label={t(entry.labelKey)} active>
              <entry.Icon />
            </RailItem>
          ) : null;
        }}
      >
        <SortableGroup
          id={RAIL_GROUP}
          items={order}
          accepts={['rail-item']}
          className="flex h-full min-w-0 flex-1 md:h-auto md:flex-none"
        >
          {/* The group owns no spacing of its own; the column's gap is the
              rail's. On a phone the rail is a tab bar and the items share its width. */}
          <div className="flex h-full min-w-0 flex-1 gap-0.5 md:h-auto md:flex-none md:flex-col md:gap-1.5">
            {order.map((id) => {
              const entry = railEntry(id);
              if (!entry || !railItemShown(id, flags)) return null;
              return <SortableRailItem key={id} id={id} {...itemProps(entry)} />;
            })}
          </div>
        </SortableGroup>
      </DragProvider>
    </Rail>
  );
}
