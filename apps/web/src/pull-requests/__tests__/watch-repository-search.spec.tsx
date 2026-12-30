import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WatchRepositorySearch } from '../screens/watched-repositories-settings/watch-repository-search';

/**
 * A row of the picker shows the reader's last click until that click's own
 * write settles, and the API ends on it. What breaks this: an earlier write's
 * answer dropping the later choice (the row flips back while it is still
 * outstanding), two writes of one repository in flight at once (the API may
 * take them out of order), or a refusal leaving the row on what was refused.
 *
 * Driven through the product package's own hooks into a repository whose
 * writes answer when a spec says.
 */

const failed = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@oppenheimer/design-system-web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/design-system-web')>()),
  toast: { error: failed },
}));

interface Write {
  name: string;
  watching: boolean;
  land: () => Promise<void>;
  refuse: () => Promise<void>;
}

const NAMES = ['acme/api', 'acme/web'];

/** What the API holds, moved only by a write that landed. */
let stored: Record<string, boolean>;
/** Every write sent, in the order it reached the API. */
let writes: Write[];
/** Whether a read after the first is refused. */
let readsFail: boolean;

const repositories = {
  repositories: async () => {
    if (readsFail) throw new Error('offline');
    return {
      items: NAMES.map((fullName, githubRepoId) => ({
        installationId: 'inst',
        githubRepoId,
        fullName,
        isPrivate: false,
        watching: stored[fullName],
      })),
      total: NAMES.length,
      page: 1,
      limit: 20,
      pages: 1,
    };
  },
  setWatching: ({ githubRepoId }: { githubRepoId: number }, watching: boolean) =>
    new Promise<void>((resolve, reject) => {
      const name = NAMES[githubRepoId];
      writes.push({
        name,
        watching,
        land: () =>
          act(async () => {
            stored[name] = watching;
            resolve();
            await settled();
          }),
        refuse: () =>
          act(async () => {
            reject(new Error('refused'));
            await settled();
          }),
      });
    }),
};

/** Long enough for an answer, its callbacks and the re-read to run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

const kernel = { container: { get: () => repositories } } as unknown as OppenheimerApp;

async function openPicker() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={kernel}>
        <WatchRepositorySearch />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'pullRequests.watch.add' }));
  await screen.findByRole('option', { name: 'acme/api' });
}

const row = (name: string) => screen.getByRole('option', { name });
const shown = (name: string) => row(name).getAttribute('aria-selected') === 'true';
const click = (name: string) =>
  act(async () => {
    fireEvent.click(row(name));
    await settled();
  });
const sent = () => writes.map(({ name, watching }) => [name, watching]);

beforeEach(() => {
  stored = { 'acme/api': false, 'acme/web': false };
  writes = [];
  readsFail = false;
  failed.mockClear();
});

afterEach(cleanup);

describe('WatchRepositorySearch', () => {
  it('keeps an unwatch on screen when the watch before it settles, and sends it only then', async () => {
    await openPicker();
    await click('acme/api');
    await click('acme/api');
    expect(shown('acme/api')).toBe(false);
    // The second waits its turn: in flight together, the API could take them in either order.
    expect(sent()).toEqual([['acme/api', true]]);

    await writes[0].land();
    expect(shown('acme/api')).toBe(false);

    await writes[1].land();
    expect(shown('acme/api')).toBe(false);
    expect(sent()).toEqual([
      ['acme/api', true],
      ['acme/api', false],
    ]);
    expect(stored['acme/api']).toBe(false);
  });

  it('holds the last of watch, unwatch, watch through each answer', async () => {
    await openPicker();
    await click('acme/api');
    await click('acme/api');
    await click('acme/api');
    expect(shown('acme/api')).toBe(true);

    for (const index of [0, 1, 2]) {
      await writes[index].land();
      expect(shown('acme/api')).toBe(true);
    }
    expect(sent().map(([, watching]) => watching)).toEqual([true, false, true]);
    expect(stored['acme/api']).toBe(true);
  });

  it('writes another repository without waiting for the first', async () => {
    await openPicker();
    await click('acme/api');
    await click('acme/web');
    expect(sent()).toEqual([
      ['acme/api', true],
      ['acme/web', true],
    ]);

    await writes[1].land();
    expect(shown('acme/api')).toBe(true);
    expect(shown('acme/web')).toBe(true);

    await writes[0].refuse();
    expect(shown('acme/api')).toBe(false);
    expect(shown('acme/web')).toBe(true);
  });

  it('puts back what the API confirmed when the last write is refused, even with no re-read', async () => {
    await openPicker();
    await click('acme/api');
    await click('acme/api');
    readsFail = true;
    await writes[0].land();
    expect(shown('acme/api')).toBe(false);

    await writes[1].refuse();
    expect(shown('acme/api')).toBe(true);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('still sends the last choice when the write before it is refused', async () => {
    await openPicker();
    await click('acme/api');
    await click('acme/api');
    await click('acme/api');
    await writes[0].refuse();
    expect(shown('acme/api')).toBe(true);

    await writes[1].land();
    await writes[2].land();
    expect(shown('acme/api')).toBe(true);
    expect(stored['acme/api']).toBe(true);
  });
});
