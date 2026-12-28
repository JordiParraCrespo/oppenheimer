import { lazy, Suspense } from 'react';
import { SearchableSectionBotsSkeleton } from '@/bots/searchable-section-bots/searchable-section-bots-skeleton';
import type { ConsoleList } from '@/lib/console';
import { SessionsSidebar } from '@/sessions/sessions-sidebar/sessions-sidebar';

/**
 * The sidebars beyond sessions load with their pages, not with the shell:
 * most visits are to sessions, and the automations trigger catalog or Plan's
 * board have no business on their first load.
 */
const AutomationsSidebar = lazy(() =>
  import('@/automations/automations-sidebar/automations-sidebar').then((module) => ({
    default: module.AutomationsSidebar,
  })),
);
const BotsSidebar = lazy(() =>
  import('@/bots/bots-sidebar/bots-sidebar').then((module) => ({
    default: module.BotsSidebar,
  })),
);
const PlanSidebar = lazy(() =>
  import('@/tasks/plan-sidebar/plan-sidebar').then((module) => ({
    default: module.PlanSidebar,
  })),
);
const AnalyticsSidebar = lazy(() =>
  import('@/analytics/analytics-sidebar/analytics-sidebar').then((module) => ({
    default: module.AnalyticsSidebar,
  })),
);
const InboxSidebar = lazy(() =>
  import('@/inbox/inbox-sidebar/inbox-sidebar').then((module) => ({
    default: module.InboxSidebar,
  })),
);
const CalendarSidebar = lazy(() =>
  import('@/calendar/calendar-sidebar/calendar-sidebar').then((module) => ({
    default: module.CalendarSidebar,
  })),
);
/** A section's Bots heading, lazy like the sidebars: it is the bots feature's, not the shell's. */
const SectionBots = lazy(() =>
  import('@/bots/section-bots/section-bots').then((module) => ({
    default: module.SectionBots,
  })),
);
/** Sessions' Bots heading, which searches its rows. */
const SearchableSectionBots = lazy(() =>
  import('@/bots/searchable-section-bots/searchable-section-bots').then((module) => ({
    default: module.SearchableSectionBots,
  })),
);

/** Every list's sidebar but Sessions', which loads with the shell. */
function sidebarOf(list: Exclude<ConsoleList, 'sessions'>) {
  switch (list) {
    case 'inbox':
      return <InboxSidebar />;
    case 'analytics':
      return <AnalyticsSidebar />;
    case 'bots':
      return <BotsSidebar />;
    case 'automations':
      return <AutomationsSidebar bots={<SectionBots section="automations" />} />;
    // Plan's two share one element, so moving between them keeps the sidebar mounted.
    case 'tasks':
    case 'calendar':
      return (
        <PlanSidebar bots={<SectionBots section="plan" />}>
          {list === 'calendar' ? (
            <Suspense fallback={null}>
              <CalendarSidebar />
            </Suspense>
          ) : null}
        </PlanSidebar>
      );
  }
}

/**
 * The sidebar body beside the rail, for the list the address is under. Route
 * composition, beside the layout that mounts it (the `-` keeps it out of the
 * route tree): the Inbox's is its list; Plan's is the tasks
 * feature's head (Tasks, TODO, Milestones, Calendar, Projects, Artifacts);
 * Analytics' is its tabs,
 * with the calendar's layers and accounts under it on the calendar; the
 * board and Milestones filter by project in the page. Every section but
 * Employees and the Inbox carries the bots placed in it: the bots feature
 * draws them, and each sidebar takes them as its `bots` slot and places
 * them where the design does. On sessions, the first page most visits
 * open, the bots' code arriving after the shell's holds its place
 * (`SearchableSectionBotsSkeleton`) so the list under it does not drop when it lands.
 * Two features that never import each other.
 */
export function ConsoleSidebar({ list }: { list: ConsoleList }) {
  if (list === 'sessions') {
    return (
      <SessionsSidebar
        bots={
          <Suspense fallback={<SearchableSectionBotsSkeleton section="sessions" />}>
            <SearchableSectionBots section="sessions" />
          </Suspense>
        }
      />
    );
  }
  return <Suspense fallback={null}>{sidebarOf(list)}</Suspense>;
}
