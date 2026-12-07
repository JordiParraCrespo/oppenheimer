import { RoutineItem, SidebarListHead } from '@oppenheimer/design-system-web';
import {
  Bot,
  CircleCheck,
  GitPullRequest,
  Sparkles,
  Terminal,
} from '@oppenheimer/design-system-web/icons';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ANALYTICS_TABS, type AnalyticsTab, takesProject } from '../lib/analytics-search';

const ICONS: Record<AnalyticsTab, ReactNode> = {
  work: <CircleCheck />,
  sessions: <Terminal />,
  ai: <Sparkles />,
  github: <GitPullRequest />,
  bots: <Bot />,
};

/**
 * Analytics' sidebar body: its tabs under the section's head, one row each,
 * as Pull requests lists its views.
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
          <RoutineItem
            key={tab}
            name={t(`analytics.tabs.${tab}`)}
            icon={ICONS[tab]}
            nativeButton={false}
            // A link in a nav, not the list item a bare row says it is.
            role="link"
            render={
              <Link
                to={`/analytics/${tab}`}
                activeProps={{ 'data-active': '', 'aria-current': 'page' }}
                search={(previous: Record<string, unknown>) => ({
                  range: previous.range,
                  project: takesProject(tab) ? previous.project : undefined,
                })}
              />
            }
          />
        ))}
      </div>
    </nav>
  );
}
