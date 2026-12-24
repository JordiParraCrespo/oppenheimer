import { AppError } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectEntity, ProjectPage } from '../project.entity';
import { ProjectsErrors } from '../projects.errors';
import { ProjectsRepository } from '../projects.repository';

/**
 * The project lookups (a session row's project, the sidebar's groups) read
 * every project in one request, with no bound; past the API's page they now
 * walk by cursor to a thousand, and a walk that stops early keeps what it read
 * and says so instead of naming the rest Unassigned without a word.
 */

const project = (id: string) => ({ id }) as ProjectEntity;
const page = (ids: string[], next: string | null): ProjectPage => ({
  items: ids.map(project),
  total: 0,
  next,
});

describe('ProjectsRepository.findEvery', () => {
  let repository: ProjectsRepository;

  beforeEach(() => {
    repository = new ProjectsRepository();
  });

  it('walks by cursor at the largest page, each project once', async () => {
    const findPage = vi
      .spyOn(repository, 'findPage')
      .mockResolvedValueOnce(page(['p-1', 'p-2'], 'c-1'))
      // A project archived between pages pushed p-2 onto the next one: it is read once.
      .mockResolvedValueOnce(page(['p-2', 'p-3'], null));

    const walk = await repository.findEvery();

    expect(walk.stoppedShort).toBeNull();
    expect(walk.items.map((row) => row.id)).toEqual(['p-1', 'p-2', 'p-3']);
    expect(findPage.mock.calls.map(([filter]) => filter)).toEqual([
      { cursor: undefined, limit: 100 },
      { cursor: 'c-1', limit: 100 },
    ]);
  });

  it('keeps what it read when a later page fails, and says it stopped short', async () => {
    vi.spyOn(repository, 'findPage')
      .mockResolvedValueOnce(page(['p-1'], 'c-1'))
      .mockRejectedValueOnce(new Error('down'));

    const walk = await repository.findEvery();

    expect(walk.items.map((row) => row.id)).toEqual(['p-1']);
    expect(walk.stoppedShort).toBeInstanceOf(AppError);
    expect((walk.stoppedShort as AppError).code).toBe(ProjectsErrors.LIST_STOPPED_SHORT.code);
  });

  it('stops at its bound and says so, rather than reading for ever', async () => {
    let at = 0;
    vi.spyOn(repository, 'findPage').mockImplementation(async () => {
      at += 1;
      return page([`p-${at}`], `c-${at}`);
    });

    const walk = await repository.findEvery();

    expect(walk.items).toHaveLength(10);
    expect(walk.stoppedShort).toBeInstanceOf(AppError);
  });

  it('fails the read when the first page fails', async () => {
    vi.spyOn(repository, 'findPage').mockRejectedValueOnce(new Error('down'));

    await expect(repository.findEvery()).rejects.toThrow('down');
  });
});

describe('ProjectsRepository.findByIds', () => {
  it('asks a page per hundred ids, each page as long as its ids', async () => {
    const repository = new ProjectsRepository();
    const ids = Array.from({ length: 150 }, (_, n) => `p-${n}`);
    const findPage = vi
      .spyOn(repository, 'findPage')
      .mockImplementation(async (filter) => page([...(filter?.ids ?? [])], null));

    const found = await repository.findByIds(ids);

    expect(found.map((row) => row.id)).toEqual(ids);
    expect(findPage.mock.calls.map(([filter]) => filter?.limit)).toEqual([100, 50]);
  });
});
