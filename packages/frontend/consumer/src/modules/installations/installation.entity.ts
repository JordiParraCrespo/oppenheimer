/** Whether the App can see every repository on the account, or a chosen few. */
export type RepositorySelection = 'all' | 'selected';

export type InstallationAccountType = 'User' | 'Organization';

/**
 * A GitHub App installation, as the console needs it: the account the
 * Oppenheimer App was installed on and what it may read there.
 *
 * `id` is the control plane's own; `githubInstallationId` is GitHub's, and is
 * only ever used on the connect call. Everything else addresses the row by
 * `id`, which is why both are carried rather than collapsed into one.
 */
export class InstallationEntity {
  constructor(
    public readonly id: string,
    public readonly organizationId: string,
    public readonly githubInstallationId: number,
    /** The account the App is installed on: `acme-labs`. */
    public readonly accountLogin: string,
    public readonly accountType: InstallationAccountType,
    public readonly repositorySelection: RepositorySelection,
    public readonly createdAt: Date,
  ) {}

  get coversEveryRepository(): boolean {
    return this.repositorySelection === 'all';
  }
}

/**
 * A GitHub App install the API has just started: the App's install URL with a
 * single-use `state` already on it, minted for this person in this workspace.
 */
export interface InstallationStart {
  /** Where to send the browser. Carries `state`. */
  url: string;
  /** The nonce GitHub will echo back on the redirect. */
  state: string;
  /** When the state stops being redeemable. */
  expiresAt: Date;
}

/** What GitHub's install redirect carries, and the connect call posts. */
export interface InstallationCallback {
  /** GitHub's own installation id, not the control plane's. */
  githubInstallationId: number;
  /** The OAuth code, exchanged once server-side and never stored. */
  code: string;
  /** The install state, nonce only: without the console's walk prefix. */
  state: string;
}

/** A repository the installation can reach, for the picker and the summary. */
export class RepositoryEntity {
  constructor(
    public readonly githubRepoId: number,
    public readonly name: string,
    public readonly fullName: string,
    public readonly defaultBranch: string,
    public readonly isPrivate: boolean,
    /** Archived on GitHub: readable, but pushes are refused. */
    public readonly archived: boolean,
    public readonly pushedAt: Date | null,
  ) {}
}

/**
 * One branch of one repository, offered as a checkout's base.
 *
 * Answered live by GitHub and never stored: the branch somebody pushed a minute
 * ago is the one they are looking for, so there is nothing here worth a cache
 * that could be stale.
 */
export class BranchEntity {
  constructor(
    public readonly name: string,
    public readonly commitSha: string,
    public readonly isProtected: boolean,
    public readonly isDefault: boolean,
  ) {}
}

/** One page of a listing GitHub answered, and how many rows the search kept across every page. */
export interface InstallationListPage<T> {
  items: T[];
  total: number;
}

/** What a read of an installation's repositories narrows to: a search, or the ids a picker holds. */
export interface RepositoryListFilter {
  q?: string;
  ids?: readonly number[];
  limit?: number;
}

/** What a read of a repository's branches narrows to. */
export interface BranchListFilter {
  q?: string;
  limit?: number;
}
