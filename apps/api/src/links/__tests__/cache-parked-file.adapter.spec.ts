import type { HostId, OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { testId } from '../../__tests__/ids.spec-support';
import {
  CacheParkedFileAdapter,
  STAGED_FILES_PER_OWNER,
} from '../infrastructure/cache-parked-file.adapter';

const image = {
  hostId: testId<HostId>('host-a'),
  sessionId: testId<SessionId>('session-1'),
  mediaType: 'image/png' as const,
  data: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
};

describe('CacheParkedFileAdapter', () => {
  it('hands an image over once, to the host it was parked for', async () => {
    const parked = new CacheParkedFileAdapter(memoryCacheFake());
    await parked.park('cmd-1', image);

    await expect(parked.collect('cmd-1', testId('host-a'))).resolves.toEqual(image);
    await expect(parked.collect('cmd-1', testId('host-a'))).resolves.toBeUndefined();
  });

  it('gives another host nothing, and leaves the image for its own', async () => {
    const parked = new CacheParkedFileAdapter(memoryCacheFake());
    await parked.park('cmd-1', image);

    await expect(parked.collect('cmd-1', testId('host-b'))).resolves.toBeUndefined();
    await expect(parked.collect('cmd-1', testId('host-a'))).resolves.toEqual(image);
  });

  describe('staged uploads', () => {
    const owner = {
      organizationId: testId<OrganizationId>('org-1'),
      userId: testId<UserId>('user-1'),
    };
    const png = (byte: number) => ({
      ...owner,
      mediaType: 'image/png' as const,
      data: Buffer.from([0x89, 0x50, byte]),
    });

    it('names an upload by its owner and bytes, so a second upload is the same id', async () => {
      const store = new CacheParkedFileAdapter(memoryCacheFake());

      const first = await store.stage(png(1));
      expect(first).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      await expect(store.stage(png(1))).resolves.toBe(first);
      await expect(store.stage({ ...png(1), userId: testId('user-2') })).resolves.not.toBe(first);
    });

    it('names the same text staged as two types twice, so neither takes the other’s type', async () => {
      const store = new CacheParkedFileAdapter(memoryCacheFake());
      const text = { ...owner, data: Buffer.from('a,b\n') };

      const asCsv = await store.stage({ ...text, mediaType: 'text/csv' });
      const asPlain = await store.stage({ ...text, mediaType: 'text/plain' });

      expect(asPlain).not.toBe(asCsv);
      const claimed = await store.claim([asCsv as string], owner, {
        hostId: testId('host-1'),
        sessionId: testId('session-1'),
      });
      expect(claimed?.[0]?.mediaType).toBe('text/csv');
    });

    it('refuses an upload past the per-person cap, but not the same bytes again', async () => {
      const store = new CacheParkedFileAdapter(memoryCacheFake());
      for (let i = 0; i < STAGED_FILES_PER_OWNER; i += 1) {
        await expect(store.stage(png(i))).resolves.toBeDefined();
      }

      await expect(store.stage(png(99))).resolves.toBeUndefined();
      await expect(store.stage(png(0))).resolves.toBeDefined();
    });

    it('parks a copy for a host under a fresh id, and keeps the upload for a retry', async () => {
      const store = new CacheParkedFileAdapter(memoryCacheFake());
      const id = (await store.stage(png(1))) as string;

      const claimed = await store.claim([id], owner, {
        hostId: testId('host-a'),
        sessionId: testId('s-1'),
      });

      expect(claimed).toHaveLength(1);
      const [{ imageId }] = claimed ?? [];
      expect(imageId).not.toBe(id);
      await expect(store.collect(imageId as string, testId('host-a'))).resolves.toMatchObject({
        sessionId: 's-1',
        data: png(1).data,
      });
      // Still staged: a create that failed after the claim can be sent again.
      await expect(
        store.claim([id], owner, { hostId: testId('host-a'), sessionId: testId('s-1') }),
      ).resolves.toHaveLength(1);
    });

    it('reads the staged bytes in order without parking them, and keeps them for a retry', async () => {
      const store = new CacheParkedFileAdapter(memoryCacheFake());
      const first = (await store.stage(png(1))) as string;
      const second = (await store.stage(png(2))) as string;

      const staged = await store.readStaged([second, first], owner);

      expect(staged?.map((file) => file.data)).toEqual([png(2).data, png(1).data]);
      await expect(store.readStaged([first], owner)).resolves.toHaveLength(1);
      await expect(
        store.readStaged([first], { ...owner, userId: testId('user-2') }),
      ).resolves.toBeUndefined();
      await expect(store.readStaged([first, 'missing'], owner)).resolves.toBeUndefined();
    });

    it('claims nothing another person staged, and nothing that is gone', async () => {
      const store = new CacheParkedFileAdapter(memoryCacheFake());
      const id = (await store.stage(png(1))) as string;
      const target = { hostId: testId<HostId>('host-a'), sessionId: testId<SessionId>('s-1') };

      await expect(
        store.claim([id], { ...owner, userId: testId('user-2') }, target),
      ).resolves.toBeUndefined();
      await expect(store.claim([id, 'missing'], owner, target)).resolves.toBeUndefined();
    });
  });
});
