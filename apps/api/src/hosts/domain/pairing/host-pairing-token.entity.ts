import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import type { HostId, UserId } from '@oppenheimer/shared';

export interface HostPairingTokenProps {
  /** The person who minted it. The host it creates belongs to them. */
  ownerUserId: UserId;
  /**
   * The name the machine is given before it exists — the console names a box
   * ("Dev box") and the host adopts it at registration, so nobody has to rename
   * a machine that defaulted to its hostname.
   */
  intendedName: string;
  /** Non-secret display prefix, so a pasted secret can be recognised. */
  prefix: string;
  /** SHA-256 of the secret, hex. The secret itself is never stored. */
  tokenHash: string;
  /** Where it was minted from, and where it was spent, both shown to the owner. */
  createdFromIp: string | null;
  redeemedFromIp: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  redeemedAt: Date | null;
  redeemedHostId: HostId | null;
  /**
   * Whether the owner's email was verified at the mint
   * (`CredentialIssuance.ownerEmailVerified`); the host it pairs inherits it.
   * Recorded here rather than at registration because the mint is the step
   * a person takes, behind `CREDENTIAL_ISSUANCE`: registration is the
   * machine's, proven by the secret alone, and by then the account may have
   * been recovered by its real owner, whose verified address would otherwise
   * vouch for a machine the squatter set up.
   */
  issuedVerified: boolean;
}

export interface MintHostPairingTokenProps {
  ownerUserId: UserId;
  intendedName: string;
  prefix: string;
  tokenHash: string;
  createdFromIp?: string | null;
  expiresAt: Date;
  issuedVerified: boolean;
}

/**
 * A registration token: host identity **before the host exists**.
 *
 * A row, not a column, as `verification` is a table in Better Auth: a token minted
 * before its subject cannot hang off it, and most never become a host. Persisting is
 * also what lets a token be revoked, expire, and show the source IPs it was minted
 * and spent from.
 *
 * Whether it may be spent is one atomic statement in the repository, since check then
 * write is a race two machines can both win (`HostRepositoryPort.redeemAndRegister`).
 */
export class HostPairingTokenEntity extends AggregateRoot<HostPairingTokenProps> {
  /** Rehydrate an existing token (used by the mapper). */
  static create(create: CreateEntityProps<HostPairingTokenProps>): HostPairingTokenEntity {
    return new HostPairingTokenEntity(create);
  }

  /** The caller holds the secret; only its digest lands here. */
  static mint(props: MintHostPairingTokenProps): HostPairingTokenEntity {
    return new HostPairingTokenEntity({
      id: randomUUID(),
      props: {
        ownerUserId: props.ownerUserId,
        intendedName: props.intendedName,
        prefix: props.prefix,
        tokenHash: props.tokenHash,
        createdFromIp: props.createdFromIp ?? null,
        redeemedFromIp: null,
        expiresAt: props.expiresAt,
        revokedAt: null,
        redeemedAt: null,
        redeemedHostId: null,
        issuedVerified: props.issuedVerified,
      },
    });
  }

  get ownerUserId(): UserId {
    return this.props.ownerUserId;
  }

  get intendedName(): string {
    return this.props.intendedName;
  }

  get prefix(): string {
    return this.props.prefix;
  }

  get tokenHash(): string {
    return this.props.tokenHash;
  }

  get createdFromIp(): string | null {
    return this.props.createdFromIp;
  }

  get redeemedFromIp(): string | null {
    return this.props.redeemedFromIp;
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  get revokedAt(): Date | null {
    return this.props.revokedAt;
  }

  get redeemedAt(): Date | null {
    return this.props.redeemedAt;
  }

  get redeemedHostId(): HostId | null {
    return this.props.redeemedHostId;
  }

  get issuedVerified(): boolean {
    return this.props.issuedVerified;
  }

  /**
   * The column is load-bearing: the redemption statement requires
   * `revokedAt IS NULL`, so without this write "revocable" would be a column
   * nobody reads and a revoked token would still pair a machine.
   */
  revoke(now: Date): void {
    if (this.props.revokedAt) return;
    this.props.revokedAt = now;
    this.setUpdatedAt(now);
  }

  public validate(): void {
    if (!this.props.ownerUserId?.trim()) {
      throw new ArgumentNotProvidedException('A pairing token must have a creator');
    }
    if (!this.props.intendedName?.trim()) {
      throw new ArgumentNotProvidedException('A pairing token must name the machine it will pair');
    }
    if (!this.props.tokenHash?.trim()) {
      throw new ArgumentNotProvidedException('A pairing token must carry the digest of its secret');
    }
  }
}
