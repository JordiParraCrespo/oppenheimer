import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';

interface Mark {
  itemKey: string;
  mark: string;
}

/**
 * The Inbox asks for its marks by the keys of the items its sources hold
 * (`POST /inbox/marks/lookup`). It used to read the newest 1000 marks, so
 * past 1000 an older `done` dropped out and its item came back. By key, a
 * mark is found however many were changed after it.
 */
test.describe('Inbox marks by key', () => {
  test('finds an old mark past the newest 1000, and leaves out keys with none', async () => {
    const { api } = await signedUpContext('inbox-marks', { verified: true });
    const old = await api.put('/api/v1/inbox/marks/approval:old', { data: { mark: 'done' } });
    expect(old.status(), await old.text()).toBe(200);

    const later = Array.from({ length: 1_000 }, (_, index) => `run:later-${index}`);
    for (let at = 0; at < later.length; at += 500) {
      const batch = await api.post('/api/v1/inbox/marks/batch', {
        data: { itemKeys: later.slice(at, at + 500), mark: 'low' },
      });
      expect(batch.status(), await batch.text()).toBe(200);
    }
    const latest = (await (await api.get('/api/v1/inbox/marks')).json()) as Mark[];
    expect(latest.some((mark) => mark.itemKey === 'approval:old')).toBe(false);

    // The page has no such cut: a walk ends at the old mark.
    const walked: string[] = [];
    let cursor: string | null = null;
    do {
      const read = await api.get('/api/v1/inbox/marks/page', {
        params: { limit: 100, ...(cursor ? { cursor } : {}) },
      });
      expect(read.status()).toBe(200);
      const page = (await read.json()) as {
        data: Mark[];
        meta: { total: number; nextCursor: string | null };
      };
      expect(page.meta.total).toBe(1_001);
      walked.push(...page.data.map((mark) => mark.itemKey));
      cursor = page.meta.nextCursor;
    } while (cursor);
    expect(walked).toHaveLength(1_001);
    expect(walked.at(-1)).toBe('approval:old');

    const lookup = await api.post('/api/v1/inbox/marks/lookup', {
      data: { itemKeys: ['approval:old', 'run:later-0', 'approval:never'] },
    });
    expect(lookup.status(), await lookup.text()).toBe(200);
    const found = ((await lookup.json()) as Mark[])
      .map((mark) => `${mark.itemKey}:${mark.mark}`)
      .sort();
    expect(found).toEqual(['approval:old:done', 'run:later-0:low']);
  });

  test('refuses more keys than one lookup takes, and a key that is not an item', async () => {
    const { api } = await signedUpContext('inbox-marks-limits', { verified: true });
    const tooMany = await api.post('/api/v1/inbox/marks/lookup', {
      data: { itemKeys: Array.from({ length: 201 }, (_, index) => `run:r${index}`) },
      failOnStatusCode: false,
    });
    expect(tooMany.status()).toBe(400);
    const notAKey = await api.post('/api/v1/inbox/marks/lookup', {
      data: { itemKeys: ['not a key'] },
      failOnStatusCode: false,
    });
    expect(notAKey.status()).toBe(400);
  });

  test('a selection marked at once answers the marks on that selection', async () => {
    const { api } = await signedUpContext('inbox-marks-batch', { verified: true });
    await api.put('/api/v1/inbox/marks/run:elsewhere', { data: { mark: 'low' } });
    const batch = await api.post('/api/v1/inbox/marks/batch', {
      data: { itemKeys: ['run:a', 'run:b'], mark: 'done' },
    });
    expect(batch.status(), await batch.text()).toBe(200);
    const answered = ((await batch.json()) as Mark[]).map((mark) => mark.itemKey).sort();
    expect(answered).toEqual(['run:a', 'run:b']);
  });
});
