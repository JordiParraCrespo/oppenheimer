import { AppError } from '@oppenheimer/frontend-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BreakdownRowName } from '../breakdown-row-name/breakdown-row-name';
import { ProjectNamesFailure } from '../components/project-names-failure';

/**
 * What both breakdown tables say about their rows. A project row holds an id
 * only, so a list of names that failed has to be said, and offered again,
 * rather than read as projects without a name.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params: { sessionId: string };
    children: ReactNode;
  }) => <a href={to.replace('$sessionId', params.sessionId)}>{children}</a>,
}));

afterEach(cleanup);

describe('ProjectNamesFailure', () => {
  // Answered, with nothing of its own to say: the alert says what the table is missing.
  const unread = new AppError({ code: '', message: 'unread' }, { status: 500 });
  const failure = (group: 'projects' | 'tasks' | 'sessions', onRetry = vi.fn()) =>
    render(<ProjectNamesFailure group={group} error={unread} onRetry={onRetry} />);

  it('says the project names failed and reads them again', () => {
    const retry = vi.fn();
    failure('projects', retry);
    expect(screen.getByRole('alert').textContent).toContain('analytics.breakdown.namesFailed');
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it.each(['sessions', 'tasks'] as const)('keeps quiet about them over %s', (group) => {
    failure(group);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('BreakdownRowName', () => {
  const name = (
    group: 'projects' | 'tasks' | 'sessions',
    row: { id: string; name: string | null },
    names?: Map<string, string>,
  ) =>
    render(
      <BreakdownRowName
        group={group}
        row={row}
        projectNames={names}
        unnamedSession="unnamed session"
        unnamedProject="unnamed project"
      />,
    ).container;

  it('leaves a project blank until the names answer, then names it or says it has none', () => {
    const row = { id: 'p1', name: null };
    expect(name('projects', row).textContent).toBe('');
    expect(name('projects', row, new Map([['p1', 'Console']])).textContent).toBe('Console');
    expect(name('projects', row, new Map()).textContent).toBe('unnamed project');
  });

  it('links a session, named or not', () => {
    const link = name('sessions', { id: 's1', name: '' }).querySelector('a');
    expect(link?.getAttribute('href')).toBe('/sessions/s1');
    expect(link?.textContent).toBe('unnamed session');
  });

  it('names a task by its title', () => {
    expect(name('tasks', { id: 't1', name: 'Ship the relay' }).textContent).toBe('Ship the relay');
  });
});
