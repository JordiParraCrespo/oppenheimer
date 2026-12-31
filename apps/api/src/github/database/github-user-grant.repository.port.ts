import type { UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';

/** A person's stored GitHub user grant, its tokens still sealed. */
export interface GithubUserGrantRecord {
  userId: UserId;
  githubUserId: number;
  login: string;
  accessTokenSealed: Buffer;
  accessExpiresAt: Date | null;
  refreshTokenSealed: Buffer | null;
  refreshExpiresAt: Date | null;
}

/**
 * The grants are keyed by person and carry no tenant: a GitHub identity is the
 * person's, like their hosts. Nothing here is reachable from a route; the
 * GitHub module's own resolvers are its only readers.
 */
export interface GithubUserGrantRepositoryPort {
  findByUserId(userId: UserId): Promise<Option<GithubUserGrantRecord>>;
  /** Keeps a grant the person just gave, over whatever they had. */
  upsert(grant: GithubUserGrantRecord): Promise<void>;
  /**
   * Stores a refresh of `read`, only while the row still holds that grant; false
   * when the person connected again meanwhile, whose newer grant stays.
   */
  replace(read: GithubUserGrantRecord, refreshed: GithubUserGrantRecord): Promise<boolean>;
  /** Deletes `read`, only while the row still holds that grant. */
  drop(read: GithubUserGrantRecord): Promise<void>;
}
