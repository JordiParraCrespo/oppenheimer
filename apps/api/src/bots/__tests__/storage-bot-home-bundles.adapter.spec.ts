import { StoredFileMissingError } from '@oppenheimer/backend-storage';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { storageServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { StorageBotHomeBundlesAdapter } from '../infrastructure/storage-bot-home-bundles.adapter';

/**
 * A bot with no kept home starts an empty one, so a storage that failed must
 * never read as "none was ever sent".
 */
describe('StorageBotHomeBundlesAdapter', () => {
  const failingWith = (error: Error) =>
    new StorageBotHomeBundlesAdapter(
      storageServiceFake({
        download: async () => {
          throw error;
        },
      }),
    );

  it('answers none for a bot whose home was never sent', async () => {
    const bundles = failingWith(new StoredFileMissingError('bot-homes/b.bundle'));

    await expect(bundles.find(testId('b'))).resolves.toBeUndefined();
    await expect(bundles.digest(testId('b'))).resolves.toBeUndefined();
  });

  it('rejects when the storage failed, a missing bucket included', async () => {
    const failure = Object.assign(new Error('The specified bucket does not exist'), {
      name: 'NoSuchBucket',
      $metadata: { httpStatusCode: 404 },
    });

    await expect(failingWith(failure).find(testId('b'))).rejects.toBe(failure);
    await expect(failingWith(failure).digest(testId('b'))).rejects.toBe(failure);
  });
});
