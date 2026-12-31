import type { AccessScope } from '@oppenheimer/backend-authz';
import type { UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { HostPairingTokenEntity } from '../domain/pairing/host-pairing-token.entity';

export interface MintFence {
  /** How many spendable tokens one person may hold. */
  cap: number;
  now: Date;
  /** The caller's own token this mint replaces, already revoked in memory. */
  replacing?: HostPairingTokenEntity;
}

/**
 * Scoped by `HostResource`, exactly as hosts are: a token belongs to the person
 * who minted it, under the same `ownerUserId` column, and pairing is a Host
 * verb rather than a noun of its own.
 */
export interface HostPairingTokenRepositoryPort {
  /**
   * Stores that `entity` was revoked and nothing else of it: a host may have
   * redeemed the token since it was loaded, and its `redeemedHostId` is what a
   * retried registration is answered from. A token revoked already keeps its
   * first revocation.
   */
  revoke(entity: HostPairingTokenEntity): Promise<void>;
  /** Tokens the caller minted, newest first. */
  findAll(scope: AccessScope): Promise<HostPairingTokenEntity[]>;
  /** One page of them, and how many there are in all. */
  findPage(scope: AccessScope, page: ListPageRequest): Promise<ListPage<HostPairingTokenEntity>>;
  /** `None` both for a missing token and for someone else's. */
  findOneById(scope: AccessScope, id: string): Promise<Option<HostPairingTokenEntity>>;
  /**
   * The token a presented secret digests to, with no access scope: the caller is
   * a machine holding the secret, which is the credential — there is no person
   * on the request to scope by. Used only to tell a retried registration from a
   * refused one; the authority on whether a token may be spent is the burn.
   */
  findOneByHash(tokenHash: string): Promise<Option<HostPairingTokenEntity>>;
  /**
   * Mint `entity` unless its owner already holds `cap` spendable tokens — not
   * redeemed, not revoked, not expired at `now` — revoking `replacing` first in
   * the same transaction. The owner's mints are serialised, so two at once cannot
   * both find room. `false` means the cap held and nothing was written, the
   * revoke included.
   */
  insertWithinCap(entity: HostPairingTokenEntity, fence: MintFence): Promise<boolean>;
  /**
   * Revoke, at `now`, every token `ownerUserId` minted up to `mintedUpTo`
   * from an unverified address that has not been spent or revoked, with no
   * access scope: a password reset is the system taking back what the account
   * held. One statement, so a registration racing it either spends the token
   * first (and its host is then found by `findPairedIssuedUnverifiedBySystem`)
   * or finds it revoked. Answers how many it revoked.
   */
  revokeUnspentIssuedUnverified(ownerUserId: UserId, mintedUpTo: Date, now: Date): Promise<number>;
}
