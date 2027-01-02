import type { UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';

/**
 * The moment before which an account's scoped credentials no longer count:
 * its last password reset. Written with the reset's revocation
 * (`OAuthGrantRepositoryPort.revokeAllForUser`); read here.
 */
export interface CredentialCutoffRepositoryPort {
  /** The account's cutoff, or `None` when its password was never reset. */
  findCutoff(userId: UserId): Promise<Option<Date>>;
}
