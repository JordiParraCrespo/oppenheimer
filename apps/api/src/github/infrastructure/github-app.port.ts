/**
 * What the application needs from the GitHub App, in this module's own
 * vocabulary. Nothing of GitHub's wire shape crosses this line — the vendor
 * stops at `github-rest.adapter.ts`, the only file that talks to it.
 */

export interface GithubRepository {
  githubRepoId: number;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  archived: boolean;
  /** ISO 8601, not a `Date`: the listing is cached in Redis as JSON, and a
   *  string round-trips losslessly where a `Date` would come back a string
   *  anyway. */
  pushedAt: string | null;
}

export interface GithubBranch {
  name: string;
  commitSha: string;
  protected: boolean;
}

/** One installation the authorizing account can see. Visibility, nothing more. */
export interface GithubInstallationRef {
  githubInstallationId: number;
}

/** GitHub's own current answer about one installation. */
export interface GithubInstallationClaim {
  githubInstallationId: number;
  accountLogin: string;
  /** GitHub's own id for the account the App is installed on: a user's id, or an organization's. */
  accountId: number;
  accountType: 'User' | 'Organization';
  repositorySelection: 'all' | 'selected';
  /** Suspended on GitHub right now, or null. Never assumed. */
  suspendedAt: Date | null;
}

/** A token narrowed to one repository, with the expiry GitHub gave it. */
export interface GithubRepositoryToken {
  token: string;
  expiresAt: Date;
}

/**
 * A person's GitHub user token, as the user authorization hands it over: with
 * expiring user tokens an eight-hour access token and a six-month refresh token,
 * without them one token and no expiry. Live credentials: never logged.
 */
export interface GithubUserTokens {
  accessToken: string;
  accessExpiresAt: Date | null;
  refreshToken: string | null;
  refreshExpiresAt: Date | null;
}

/** Who authorized: GitHub's own id and login for the account behind the token. */
export interface GithubUserIdentity {
  githubUserId: number;
  login: string;
}

/** What one install redirect's code proves, and the token it was exchanged for. */
export interface GithubUserAuthorization {
  installations: GithubListRead<GithubInstallationRef>;
  user: GithubUserIdentity;
  tokens: GithubUserTokens;
}

/**
 * The authorizing person's own standing in one organization, as GitHub
 * reports it to their user token: whether the membership is accepted, and
 * whether it is an owner's (`admin`).
 */
export interface GithubOrganizationMembership {
  active: boolean;
  admin: boolean;
}

/** A list read a bounded number of pages, so a caller never takes part of it for all of it. */
export interface GithubListRead<T> {
  items: T[];
  /** GitHub had more than the pages read: something missing from `items` may still exist. */
  stoppedShort: boolean;
}

/** A repository's branches, and the one it defaults to. */
export interface GithubBranchListing extends GithubListRead<GithubBranch> {
  defaultBranch: string;
}

export interface GithubAppPort {
  isConfigured(): boolean;
  /**
   * Exchange the OAuth code from the install redirect and return which
   * installations that account can see.
   *
   * This is the first half of the claim proof (seeing is not controlling: see
   * `InstallationClaimResolver`), and it has no fallback: matching the
   * installation's `account.login` against the caller's linked GitHub account
   * fails for organization installations, where that login is the org rather
   * than a user account. The code is used once, here, and never stored. The
   * user token it is exchanged for comes back with it, with the account it
   * belongs to, so the Pull requests area can later act in that person's name;
   * the caller decides whether to keep it.
   */
  listUserInstallations(code: string): Promise<GithubUserAuthorization>;
  /**
   * The authorizing person's membership in an organization, read with the user
   * token their install code bought, counted against them.
   *
   * `null` when GitHub will not say (`403`, `404`): they are not a member, or
   * the App lacks the **Members: read** organization permission. Either way a
   * claim on that organization cannot be proven, and the caller refuses it.
   */
  readOrganizationMembership(
    authorization: GithubUserAuthorization,
    organizationLogin: string,
  ): Promise<GithubOrganizationMembership | null>;
  /**
   * A fresh user token from a refresh token; GitHub rotates the refresh token too.
   * `GITHUB_005` only when GitHub says that the token itself is spent: any other
   * failure is another code, and the token may still be good.
   */
  refreshUserToken(refreshToken: string): Promise<GithubUserTokens>;
  /**
   * A token for the whole installation with the App's own permissions, valid for
   * an hour: what the Pull requests area reads repositories through when nobody's
   * user token is involved. Never stored.
   */
  mintInstallationToken(githubInstallationId: number): Promise<GithubRepositoryToken>;
  /**
   * What GitHub says about one installation right now, read with the App's own
   * JWT rather than taken from the redirect.
   *
   * It is a separate call because the suspension is the part a claim cannot be
   * trusted for: without it, re-posting the redirect would clear a suspension
   * GitHub still holds, and the row would look usable until a webhook said
   * otherwise.
   */
  readInstallation(githubInstallationId: number): Promise<GithubInstallationClaim>;
  listInstallationRepositories(
    githubInstallationId: number,
  ): Promise<GithubListRead<GithubRepository>>;
  /**
   * One repository, by GitHub's own id.
   *
   * GitHub refuses it when the installation does not cover it, and that refusal
   * *is* `GITHUB_010` — which is why naming one repository is a lookup here rather
   * than a `find()` over the installation's whole catalogue.
   */
  readRepository(githubInstallationId: number, githubRepoId: number): Promise<GithubRepository>;
  listRepositoryBranches(
    githubInstallationId: number,
    githubRepoId: number,
  ): Promise<GithubBranchListing>;
  /**
   * An installation access token narrowed to one repository, with contents and
   * metadata only, valid for an hour.
   *
   * A live call every time — nothing caches the result — so it fails the moment
   * the repository leaves the installation or the App's permissions narrow.
   */
  mintRepositoryToken(
    githubInstallationId: number,
    githubRepoId: number,
  ): Promise<GithubRepositoryToken>;
}
