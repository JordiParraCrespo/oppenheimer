import type {
  AnalyticsBreakdownRow,
  ProjectEntity,
  SessionAnalyticsBreakdownRow,
} from '@oppenheimer/frontend-consumer';
import { projectEntity } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsBreakdownTable } from '../sections/analytics-breakdown-table';
import { SessionsBreakdownTable } from '../sections/sessions-breakdown-table';

/**
 * Both breakdown tables over their rows and the projects' list, whose reads
 * are mocked at the product package. A table that dropped the names' failure,
 * or its retry, would show rows with no name and nothing said about it.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const reads = vi.hoisted(() => ({
  group: 'projects' as 'projects' | 'sessions',
  rows: [] as unknown[],
  projects: undefined as unknown[] | undefined,
  projectsError: null as Error | null,
  refetchProjects: vi.fn(),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => {
  const page = () => ({
    data: { rows: reads.rows, total: reads.rows.length, page: 1, limit: 20, pages: 1 },
    error: null,
  });
  return {
    useSuspenseAnalyticsBreakdown: page,
    useSuspenseSessionAnalyticsBreakdown: page,
    useProjects: ({ select }: { select: (list: ProjectEntity[]) => unknown }) => ({
      data: reads.projects && select(reads.projects as ProjectEntity[]),
      error: reads.projectsError,
      refetch: reads.refetchProjects,
    }),
  };
});

// The address is held by the views' own specs; here it only says the grouping.
vi.mock('../hooks/use-analytics-breakdown-query', () => ({
  useAnalyticsBreakdownQuery: () => ({ group: reads.group }),
}));
vi.mock('../hooks/use-session-analytics-breakdown-query', () => ({
  useSessionAnalyticsBreakdownQuery: () => ({ group: reads.group }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ params, children }: { params: { sessionId: string }; children: ReactNode }) => (
    <a href={`/sessions/${params.sessionId}`}>{children}</a>
  ),
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
}));

afterEach(() => {
  cleanup();
  Object.assign(reads, { group: 'projects', rows: [], projects: undefined, projectsError: null });
  reads.refetchProjects.mockReset();
});

const figures: Omit<AnalyticsBreakdownRow & SessionAnalyticsBreakdownRow, 'id' | 'name'> = {
  projectId: null,
  sessions: 1,
  openSeconds: 60,
  attendedSeconds: 60,
  durationSeconds: 60,
  workingSeconds: null,
  blockedSeconds: null,
  restarts: 0,
  pullsFollowed: 0,
  tokens: 10,
  unpricedTokens: 0,
  fiveHourPercent: null,
  costUsd: null,
  sevenDayPercent: null,
  toolCalls: 2,
};
const row = (id: string, name: string | null = null) => ({ ...figures, id, name });

describe.each([
  ['Analytics', AnalyticsBreakdownTable, 'analytics.breakdown'],
  ['Sessions', SessionsBreakdownTable, 'analytics.sessions.breakdown'],
])('the breakdown table of the %s tab', (_tab, Table, copy) => {
  it.each([
    ['over its rows', [row('Console')]],
    ['with no rows', []],
  ])('says the project names failed %s, and reads them again on Retry', (_label, rows) => {
    reads.rows = rows;
    reads.projectsError = new Error('offline');
    render(<Table locale="en" />);

    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(reads.refetchProjects).toHaveBeenCalledOnce();
  });

  it('names each project row from the list, and says which have no name', () => {
    reads.rows = [row('Console'), row('gone')];
    reads.projects = [projectEntity('Console')];
    render(<Table locale="en" />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Console')).toBeTruthy();
    expect(screen.getByText(`${copy}.unnamedProject`)).toBeTruthy();
  });

  it('links each session row, and says nothing of project names it does not show', () => {
    reads.group = 'sessions';
    reads.rows = [row('s1', 'Fix login'), row('s2', '')];
    reads.projectsError = new Error('offline');
    render(<Table locale="en" />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('link', { name: 'Fix login' }).getAttribute('href')).toBe(
      '/sessions/s1',
    );
    expect(screen.getByRole('link', { name: `${copy}.unnamedSession` }).getAttribute('href')).toBe(
      '/sessions/s2',
    );
  });
});
