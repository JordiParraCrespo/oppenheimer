import type { GithubTokenKind, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';

/** One repository a token opens, as GitHub listed it when the token was last checked. */
export interface GithubTokenRepositoryRecord {
  githubRepoId: number;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  archived: boolean;
}

/** A person's stored GitHub token, its secret still sealed. */
export interface GithubTokenRecord {
  id: string;
  userId: UserId;
  label: string;
  kind: GithubTokenKind;
  githubUserId: number;
  login: string;
  tokenSealed: Buffer;
  scopes: string | null;
  expiresAt: Date | null;
  repositories: GithubTokenRepositoryRecord[];
  /** GitHub held more than the `repositories` kept. */
  stoppedShort: boolean;
  checkedAt: Date;
  refusedAt: Date | null;
  createdAt: Date;
}

/** What a check of the token against GitHub found. */
export type GithubTokenCheck = Pick<
  GithubTokenRecord,
  | 'kind'
  | 'githubUserId'
  | 'login'
  | 'scopes'
  | 'expiresAt'
  | 'repositories'
  | 'stoppedShort'
  | 'checkedAt'
>;

export interface GithubTokenPinRecord {
  githubRepoId: number;
  tokenId: string;
}

/**
 * A person's tokens and pins, keyed by person and carrying no tenant: like the
 * user grant, a GitHub credential is the person's. Every read and write names
 * the person, so nobody reaches another's token by its id.
 */
export interface GithubTokenRepositoryPort {
  /** Oldest first. */
  findOwn(userId: UserId): Promise<GithubTokenRecord[]>;
  /** One page of them, and how many there are in all. */
  findOwnPage(userId: UserId, page: ListPageRequest): Promise<ListPage<GithubTokenRecord>>;
  findOneOwn(userId: UserId, id: string): Promise<Option<GithubTokenRecord>>;
  /** The new token's id, or `label_taken` when the person already has one with that label. */
  insert(
    token: Omit<GithubTokenRecord, 'id' | 'createdAt' | 'refusedAt'>,
  ): Promise<{ id: string } | 'label_taken'>;
  /** False when the person has no such token; `label_taken` when the label is another token's. */
  relabel(userId: UserId, id: string, label: string): Promise<boolean | 'label_taken'>;
  /** Records a successful check, which also clears a refusal. False when there is no such token. */
  recordCheck(userId: UserId, id: string, check: GithubTokenCheck): Promise<boolean>;
  /** Marks the token refused by GitHub, so it is not chosen until a check succeeds. */
  recordRefusal(userId: UserId, id: string, at: Date): Promise<void>;
  /** False when the person has no such token. Its pins go with it. */
  delete(userId: UserId, id: string): Promise<boolean>;

  findPins(userId: UserId): Promise<GithubTokenPinRecord[]>;
  /** Replaces the repository's pin, if any. */
  pin(userId: UserId, pin: GithubTokenPinRecord): Promise<void>;
  /** Idempotent. */
  unpin(userId: UserId, githubRepoId: number): Promise<void>;
}
