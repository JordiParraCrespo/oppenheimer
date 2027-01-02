import { retryOnVersionConflict, VersionConflictException } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import { HostChangedConcurrentlyError } from './host-errors.factory';

/**
 * How every host command answers losing a write to another one: `attempt`
 * (load, decide, save) runs once more on a fresh read, and losing that try
 * too is `HOSTS_009`. Each attempt must load the host itself, since the copy
 * that lost was decided on a state that no longer exists.
 */
export async function retryHostWrite<T>(hostId: HostId, attempt: () => Promise<T>): Promise<T> {
  try {
    return await retryOnVersionConflict(attempt);
  } catch (error) {
    if (!(error instanceof VersionConflictException)) throw error;
    throw new HostChangedConcurrentlyError({
      detail: `Host ${hostId} was written by someone else, again on the retry`,
      cause: error,
    });
  }
}
