import { heyApiSdk } from '@oppenheimer/api-client';
import { AppError } from '@oppenheimer/frontend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxRepository } from '../inbox.repository';

vi.mock('@oppenheimer/api-client', () => ({
  heyApiSdk: { findInboxReports: vi.fn(), lookupInboxMarks: vi.fn() },
}));

/**
 * The Inbox's two capped reads. Past 100 open reports the older ones became
 * unreachable: the reports are walked by cursor, and a page that fails after
 * the first keeps what was read and says the walk stopped short. Marks are
 * asked by key in lookups the API takes (at most 200 keys each).
 */

/** What the generated SDK resolves to on success. */
const ok = (data: unknown) => ({ data, response: { status: 200 } }) as never;
const failed = () => ({ error: { status: 500 }, response: { status: 500 } }) as never;

function report(id: string) {
  return {
    id,
    title: id,
    body: '',
    source: '',
    link: null,
    images: [],
    status: 'open',
    answer: null,
    answeredAt: null,
    createdAt: '2026-11-10T10:00:00.000Z',
  };
}

const page = (ids: string[], nextCursor: string | null) =>
  ok({ data: ids.map(report), meta: { limit: 100, nextCursor } });

describe('InboxRepository.findOpenReports', () => {
  let repository: InboxRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new InboxRepository();
  });

  it('follows nextCursor until it is null, asking only for the open ones', async () => {
    vi.mocked(heyApiSdk.findInboxReports)
      .mockResolvedValueOnce(page(['r1', 'r2'], 'c1'))
      .mockResolvedValueOnce(page(['r3'], null));

    const walk = await repository.findOpenReports();

    expect(walk.reports.map((each) => each.id)).toEqual(['r1', 'r2', 'r3']);
    expect(walk.stoppedShort).toBeNull();
    expect(
      vi.mocked(heyApiSdk.findInboxReports).mock.calls.map(([options]) => options?.query),
    ).toEqual([
      { status: 'open', limit: 100 },
      { status: 'open', limit: 100, cursor: 'c1' },
    ]);
  });

  it('keeps the reports it read when a later page fails, and says it stopped short', async () => {
    vi.mocked(heyApiSdk.findInboxReports)
      .mockResolvedValueOnce(page(['r1', 'r2'], 'c1'))
      .mockResolvedValueOnce(failed());

    const walk = await repository.findOpenReports();

    expect(walk.reports.map((each) => each.id)).toEqual(['r1', 'r2']);
    expect(walk.stoppedShort).toBeInstanceOf(AppError);
    expect(walk.stoppedShort).toMatchObject({ code: 'INBOX_CLIENT_007' });
  });

  it('fails the read when the first page fails: there is nothing to keep', async () => {
    vi.mocked(heyApiSdk.findInboxReports).mockResolvedValueOnce(failed());
    await expect(repository.findOpenReports()).rejects.toBeInstanceOf(AppError);
  });
});

describe('InboxRepository.lookupMarks', () => {
  let repository: InboxRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new InboxRepository();
  });

  it('asks every key once, in lookups of at most 200, and joins the answers', async () => {
    vi.mocked(heyApiSdk.lookupInboxMarks).mockImplementation(async (options) => {
      const [first] = options.body.itemKeys;
      return ok([{ itemKey: first, mark: 'done', until: null, updatedAt: '2025-01-01T00:00:00Z' }]);
    });
    const keys = Array.from({ length: 450 }, (_, index) => `run:r${index}`);

    const marks = await repository.lookupMarks([...keys, 'run:r0']);

    const asked = vi
      .mocked(heyApiSdk.lookupInboxMarks)
      .mock.calls.map(([options]) => options.body.itemKeys);
    expect(asked.map((chunk) => chunk.length)).toEqual([200, 200, 50]);
    expect(asked.flat()).toEqual(keys);
    expect(marks.map((mark) => mark.itemKey)).toEqual(['run:r0', 'run:r200', 'run:r400']);
  });

  it('asks nothing for no keys', async () => {
    await expect(repository.lookupMarks([])).resolves.toEqual([]);
    expect(heyApiSdk.lookupInboxMarks).not.toHaveBeenCalled();
  });

  it('fails whole when one lookup fails: a mark left out would bring a done item back', async () => {
    vi.mocked(heyApiSdk.lookupInboxMarks)
      .mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(failed());
    const keys = Array.from({ length: 250 }, (_, index) => `run:r${index}`);
    await expect(repository.lookupMarks(keys)).rejects.toBeInstanceOf(AppError);
  });
});
