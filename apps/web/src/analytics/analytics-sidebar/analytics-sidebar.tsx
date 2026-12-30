import { RoutineItem, SidebarListHead } from '@oppenheimer/design-system-web';
import {
  Bot,
  ChartColumn,
  CircleCheck,
  Cpu,
  Gauge,
  GitPullRequest,
  Sparkles,
  Terminal,
  Wrench,
} from '@oppenheimer/design-system-web/icons';
import { Link } from '@tanstack/react-router';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AI_PAGES,
  type AiPage,
  ANALYTICS_TABS,
  type AnalyticsAddress,
  type AnalyticsTab,
  aiPagePath,
  takesProject,
} from '../lib/analytics-search';

const ICONS: Record<AnalyticsTab, ReactNode> = {
  work: <CircleCheck />,
  sessions: <Terminal />,
  ai: <Sparkles />,
  github: <GitPullRequest />,
  bots: <Bot />,
};

const AI_ICONS: Record<AiPage, ReactNode> = {
  overview: <ChartColumn />,
  models: <Cpu />,
  tools: <Wrench />,
  limits: <Gauge />,
};

/** A row's link keeps the range or the picked days, and the project where the tab takes one. */
const keepSearch = (tab: AnalyticsTab) => (previous: Partial<AnalyticsAddress>) => ({
  range: previous.range,
  from: previous.from,
  to: previous.to,
  project: takesProject(tab) ? previous.project : undefined,
});

/**
 * Analytics' sidebar body: its tabs under the section's head, one row each,
 * as Pull requests lists its views; AI's pages are rows indented under it.
 * The AI row stays the Overview's link, and only the page shown is lit, so
 * the AI row and its Overview row are never lit together.
 * A row keeps the range and the project, so switching tab compares the same
 * period of the same work (a tab with no project drops it). The
 * router's link lights the row (`data-active`), the one reading of the
 * location, so two rows are never lit while the next tab loads.
 */
export function AnalyticsSidebar() {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t('analytics.tabs.label')}
      className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto pb-5"
    >
      <SidebarListHead label={t('analytics.title')} />
      <div className="flex flex-col gap-0.5 px-3 pt-1 pb-3">
        {ANALYTICS_TABS.map((tab) => (
          <Fragment key={tab}>
            <RoutineItem
              name={t(`analytics.tabs.${tab}`)}
              icon={ICONS[tab]}
              nativeButton={false}
              // A link in a nav, not the list item a bare row says it is.
              role="link"
              render={
                <Link
                  to={`/analytics/${tab}`}
                  // The address also holds the page and the grouping, which a row drops.
                  activeOptions={{ includeSearch: false }}
                  activeProps={
                    tab === 'ai' ? undefined : { 'data-active': '', 'aria-current': 'page' }
                  }
                  search={keepSearch(tab)}
                />
              }
            />
            {tab === 'ai'
              ? AI_PAGES.map((page) => (
                  <RoutineItem
                    key={page}
                    name={t(`analytics.ai.pages.${page}`)}
                    icon={AI_ICONS[page]}
                    nativeButton={false}
                    role="link"
                    className="pl-7"
                    render={
                      <Link
                        to={aiPagePath(page)}
                        activeOptions={{ exact: true, includeSearch: false }}
                        activeProps={{ 'data-active': '', 'aria-current': 'page' }}
                        search={keepSearch('ai')}
                      />
                    }
                  />
                ))
              : null}
          </Fragment>
        ))}
      </div>
    </nav>
  );
}
