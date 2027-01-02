import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentNotProvidedException,
  ArgumentOutOfRangeException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  type OrganizationId,
  type ResourceScope,
  type Scope,
  sortScopes,
  toResourceScope,
  type UserId,
} from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { generateApiTokenSecret } from './api-token-secret.factory';
import { ApiTokenRevokedDomainEvent } from './events/api-token-revoked.domain-event';
import { isIpAllowed } from './ip-allowlist.policy';

/**
 * The granularity of `lastUsedAt`. The column answers "is this token still in
 * use?", which a minute answers as well as a millisecond — and a token polled
 * ten times a second no longer costs ten row versions a second.
 */
export const LAST_USED_GRANULARITY_MS = 60_000;

/** Whether a use at `now` is worth recording, at {@link LAST_USED_GRANULARITY_MS}. */
export function isLastUseStale(lastUsedAt: Date | null, now: Date): boolean {
  return (
    !lastUsedAt ||
    Time.fromDate(now)
      .since(Time.fromDate(lastUsedAt))
      .compareTo(Duration.milliseconds(LAST_USED_GRANULARITY_MS)) >= 0
  );
}

export interface ApiTokenProps {
  /** Owner. The token's reach is re-derived from this user on every request. */
  userId: UserId;
  name: string;
  prefix: string;
  /** SHA-256 digest of the secret. The secret itself is never stored. */
  tokenHash: string;
  scopes: Scope[];
  /** `null` — follow the owner's memberships; otherwise a fixed allowlist. */
  organizationIds: OrganizationId[] | null;
  ipAllowlist: string[] | null;
  expiresAt: Date | null;
  /**
   * A read-model fact, rehydrated from the row: the aggregate never records a
   * use. The repository stamps it (`touchLastUsedAt`) when
   * {@link isLastUseStale} says a use is worth recording.
   */
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  /**
   * When the chain of credentials that minted this token began: the browser
   * session's sign-in, or the `issuedAt` of the token or grant it was minted
   * with. Never later than the mint. A password reset refuses every token
   * whose chain began before it, so one minted by a pre-reset credential in a
   * request that raced the reset is refused too (`predatesCutoff`).
   */
  issuedAt: Date;
}

export interface IssueApiTokenProps {
  userId: UserId;
  name: string;
  scopes: Scope[];
  organizationIds?: OrganizationId[] | null;
  ipAllowlist?: string[] | null;
  /** `null`/omitted mints a token that does not expire. */
  expiresInDays?: number | null;
  /**
   * When the credential minting it began its chain (`ApiTokenProps.issuedAt`);
   * omitted, or later than `now`, the token's chain begins at its mint.
   */
  issuedUnder?: Date | null;
  /** When it is minted: its lifetime and, with no minter, its chain start here. */
  now: Date;
}

/** The `kind` an API token's credential context carries. */
export const API_TOKEN_CREDENTIAL_KIND = 'api-token';

/** Why a credential was refused; see `rejectionReason`. */
export type ApiTokenRejection = 'revoked' | 'expired' | 'ip-not-allowed';

const MAX_EXPIRY_DAYS = 3650;

/**
 * A token carries a set of {@link Scope}s and an optional organization
 * restriction. It never carries authority of its own: what it can actually do
 * is the intersection of its scopes with whatever its owner's roles still
 * permit at request time, so revoking a role instantly narrows every token
 * that user issued.
 */
export class ApiTokenEntity extends AggregateRoot<ApiTokenProps> {
  /** Rehydrate an existing token (used by the mapper). */
  static create(create: CreateEntityProps<ApiTokenProps>): ApiTokenEntity {
    return new ApiTokenEntity(create);
  }

  /**
   * Mint a new token. Returns the aggregate alongside the plaintext secret,
   * which is the only time it exists — the aggregate keeps just the digest.
   */
  static issue(props: IssueApiTokenProps): {
    token: ApiTokenEntity;
    secret: string;
  } {
    const { now } = props;
    const { secret, prefix, hash } = generateApiTokenSecret();

    if (props.expiresInDays != null) {
      if (!Number.isInteger(props.expiresInDays) || props.expiresInDays < 1) {
        throw new ArgumentOutOfRangeException('expiresInDays must be a positive whole number');
      }
      if (props.expiresInDays > MAX_EXPIRY_DAYS) {
        throw new ArgumentOutOfRangeException(`expiresInDays must not exceed ${MAX_EXPIRY_DAYS}`);
      }
    }

    const token = new ApiTokenEntity({
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      props: {
        userId: props.userId,
        name: props.name.trim(),
        prefix,
        tokenHash: hash,
        scopes: sortScopes(props.scopes),
        organizationIds: toResourceScope(props.organizationIds).organizationIds,
        ipAllowlist: props.ipAllowlist?.length ? [...props.ipAllowlist] : null,
        expiresAt:
          props.expiresInDays == null
            ? null
            : Time.fromDate(now).add(Duration.days(props.expiresInDays)).toDate(),
        lastUsedAt: null,
        revokedAt: null,
        issuedAt:
          props.issuedUnder && props.issuedUnder.getTime() < now.getTime()
            ? props.issuedUnder
            : now,
      },
    });

    return { token, secret };
  }

  get userId(): UserId {
    return this.props.userId;
  }

  get name(): string {
    return this.props.name;
  }

  get prefix(): string {
    return this.props.prefix;
  }

  get tokenHash(): string {
    return this.props.tokenHash;
  }

  get scopes(): Scope[] {
    return this.props.scopes;
  }

  get organizationIds(): OrganizationId[] | null {
    return this.props.organizationIds;
  }

  get ipAllowlist(): string[] | null {
    return this.props.ipAllowlist;
  }

  get expiresAt(): Date | null {
    return this.props.expiresAt;
  }

  get lastUsedAt(): Date | null {
    return this.props.lastUsedAt;
  }

  get revokedAt(): Date | null {
    return this.props.revokedAt;
  }

  get issuedAt(): Date {
    return this.props.issuedAt;
  }

  /** The organization restriction in the shape the shared helpers expect. */
  get resourceScope(): ResourceScope {
    return { organizationIds: this.props.organizationIds };
  }

  isRevoked(): boolean {
    return this.props.revokedAt !== null;
  }

  isExpired(now: Date): boolean {
    return this.props.expiresAt !== null && this.props.expiresAt.getTime() <= now.getTime();
  }

  /**
   * Why this token may not be used right now, or `null` if it may. The source
   * address is required whenever the token carries an IP allowlist.
   */
  rejectionReason(options: { now: Date; ipAddress?: string | null }): ApiTokenRejection | null {
    if (this.isRevoked()) return 'revoked';
    if (this.isExpired(options.now)) return 'expired';
    if (!isIpAllowed(this.props.ipAllowlist, options.ipAddress)) return 'ip-not-allowed';
    return null;
  }

  /** Idempotent: revoking twice keeps the first timestamp. */
  revoke(now: Date): void {
    if (this.isRevoked()) return;
    this.props.revokedAt = now;
    this.addEvent(
      new ApiTokenRevokedDomainEvent({
        aggregateId: this.id,
        userId: this.props.userId,
        tokenHash: this.props.tokenHash,
        metadata: { timestamp: now.getTime() },
        reason:
          'Token was revoked; its cached delegated session must be dropped so the credential stops working immediately',
      }),
    );
  }

  validate(): void {
    if (!this.props.userId) {
      throw new ArgumentNotProvidedException('An API token must belong to a user');
    }
    if (!this.props.name) {
      throw new ArgumentNotProvidedException('An API token must have a name');
    }
    if (this.props.scopes.length === 0) {
      throw new ArgumentNotProvidedException('An API token must grant at least one scope');
    }
  }
}
