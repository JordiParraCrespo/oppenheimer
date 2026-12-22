import { projectEntity } from '@oppenheimer/frontend-consumer/testing';
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useProjectNames } from '../hooks/use-project-names';

/** The names the breakdown tables read by id, off the projects' query, mocked here. */
const query = vi.hoisted(() => ({
  projects: undefined as unknown[] | undefined,
  error: null as Error | null,
  refetch: vi.fn(),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useProjects: ({ select }: { select: (list: unknown[]) => unknown }) => ({
    data: query.projects && select(query.projects),
    error: query.error,
    refetch: query.refetch,
  }),
}));

it('names a project by its id once the list answers', () => {
  query.projects = [projectEntity('Console')];
  const { result } = renderHook(() => useProjectNames());
  expect(result.current.names?.get('Console')).toBe('Console');
});

it('hands on a list that failed, with no names, and reads it again on a retry', () => {
  query.projects = undefined;
  query.error = new Error('offline');
  const { result } = renderHook(() => useProjectNames());
  expect(result.current).toMatchObject({ names: undefined, error: query.error });

  result.current.retry();
  expect(query.refetch).toHaveBeenCalledOnce();
});
