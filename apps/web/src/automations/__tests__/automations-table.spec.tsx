import type { AutomationPage } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationsTable } from '../tables/automations-table/automations-table';

/**
 * The Automations tab was every automation in one answer, narrowed and
 * counted in the browser, however many a workspace had. The tab now asks the
 * API for the URL's filters and page, and draws the API's counts, facets and
 * total: what breaks this is a tab that counts or pages the rows on screen.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: object) => (options ? `${key}:${JSON.stringify(options)}` : key),
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const search = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useSearch: () => search.current,
  Link: () => null,
}));

const findPage = vi.hoisted(() => vi.fn());
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseAutomationPage: (filter: unknown) => ({ data: findPage(filter), error: null }),
  useProjects: () => ({ data: new Map([['project-1', 'Web']]) }),
}));

vi.mock('@/lib/console', () => ({ useConsoleDialog: () => ({ open: vi.fn() }) }));
vi.mock('../hooks/use-automation-actions', () => ({
  useAutomationActions: () => ({ failure: null, failedId: null, removeFailure: null }),
}));
vi.mock('../lib/automation-view', async (original) => ({
  ...(await original<typeof import('../lib/automation-view')>()),
  automationSubline: () => '',
}));
vi.mock('../lib/trigger-text', () => ({ automationTriggerText: () => '' }));
vi.mock('../tables/automations-table/automation-table-row', () => ({
  AutomationTableRow: ({ automation }: { automation: { name: string } }) => (
    <div>{automation.name}</div>
  ),
}));

const automation = (id: string) =>
  ({ id, name: id, projectId: 'project-1', triggers: [], isPaused: false }) as never;

function page(over: Partial<AutomationPage> = {}): AutomationPage {
  return {
    items: [automation('a-26')],
    total: 140,
    page: 2,
    limit: 25,
    pages: 6,
    counts: { all: 140, active: 90, paused: 50 },
    facets: { owners: ['project-1'], sources: ['schedule', 'slack'] },
    ...over,
  } as AutomationPage;
}

beforeEach(() => {
  search.current = { status: 'paused', project: 'project-1', trigger: 'schedule', page: 2 };
  findPage.mockReset().mockReturnValue(page());
  navigate.mockReset();
});
afterEach(cleanup);

describe('AutomationsTable', () => {
  it("asks the API for the URL's filters and page", () => {
    render(<AutomationsTable />);

    expect(findPage).toHaveBeenCalledWith({
      status: 'paused',
      projectId: 'project-1',
      trigger: 'schedule',
      page: 2,
    });
  });

  it("draws the API's counts and total, never the rows on screen", () => {
    render(<AutomationsTable />);

    expect(screen.getByText('a-26')).toBeTruthy();
    expect(
      screen.getByText(/automations\.runs\.range:\{"from":26,"to":26,"total":140\}/),
    ).toBeTruthy();
    expect(screen.getAllByText('50').length).toBeGreaterThan(0);
  });

  it('turns to the next page in the URL', () => {
    render(<AutomationsTable />);

    fireEvent.click(screen.getByRole('button', { name: 'automations.runs.next' }));

    const [{ search: next }] = navigate.mock.calls[0] as [{ search: (from: object) => object }];
    expect(next({ status: 'paused', page: 2 })).toEqual({ status: 'paused', page: 3 });
  });

  it('says the workspace has none only when the API says no project has one', () => {
    findPage.mockReturnValue(
      page({ items: [], total: 0, page: 1, pages: 0, facets: { owners: [], sources: [] } }),
    );
    render(<AutomationsTable />);
    expect(screen.getByText('automations.page.emptyTitle')).toBeTruthy();
  });
});
