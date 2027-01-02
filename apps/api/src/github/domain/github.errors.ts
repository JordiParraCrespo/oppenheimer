import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

export const GithubErrors = {
  /**
   * Also raised for an installation that exists but belongs to another
   * workspace, or one GitHub has told us was deleted. Distinguishing those
   * would confirm the id, which is the probing oracle the api-token module
   * already avoids.
   */
  INSTALLATION_NOT_FOUND: {
    code: 'GITHUB_001',
    message: 'GitHub installation not found',
    httpStatus: 404,
  },
  /**
   * Every GitHub-backed route answers this when the App's credentials are
   * absent. The module still boots and `GET /installations` still answers —
   * an unconfigured deployment has no installations, not a broken API.
   */
  APP_NOT_CONFIGURED: {
    code: 'GITHUB_002',
    message: 'The GitHub App is not configured on this server',
    httpStatus: 503,
  },
  /**
   * `githubInstallationId` is unique among live rows, so a second workspace
   * claiming an installation is a conflict rather than a constraint violation
   * surfacing as a 500.
   */
  INSTALLATION_ALREADY_CONNECTED: {
    code: 'GITHUB_003',
    message: 'That GitHub installation is already connected to another workspace',
    httpStatus: 409,
  },
  /**
   * The claim proof failed: GitHub does not list the claimed installation for
   * the account that authorized the code (see `ConnectInstallationCommandHandler`).
   */
  INSTALLATION_NOT_CLAIMABLE: {
    code: 'GITHUB_004',
    message: 'That installation is not yours to connect',
    httpStatus: 403,
  },
  /** The OAuth code from the installation redirect was expired or already used. */
  AUTHORIZATION_CODE_REJECTED: {
    code: 'GITHUB_005',
    message: 'GitHub rejected the authorization code',
    httpStatus: 400,
  },
  /** The tenant comes from the resolved access scope, never from the body. */
  NO_ACTIVE_ORGANIZATION: {
    code: 'GITHUB_006',
    message: 'GitHub installations are connected inside an organization',
    httpStatus: 400,
  },
  /** `X-Hub-Signature-256` did not match an HMAC of the exact bytes received. */
  WEBHOOK_SIGNATURE_INVALID: {
    code: 'GITHUB_007',
    message: 'Invalid GitHub webhook signature',
    httpStatus: 400,
  },
  /**
   * GitHub suspended the installation, or it was uninstalled. The row stays so
   * the console can say why the repositories stopped resolving; nothing is
   * listed and no token is minted while it holds.
   */
  INSTALLATION_SUSPENDED: {
    code: 'GITHUB_008',
    message: 'That GitHub installation is suspended or no longer installed',
    httpStatus: 409,
  },
  /**
   * GitHub answered with an error, or did not answer, or a person's token for it could
   * not be renewed just now. Never a bare 500.
   */
  UPSTREAM_FAILED: {
    code: 'GITHUB_009',
    message: 'GitHub could not be reached or rejected the request',
    httpStatus: 502,
  },
  /**
   * The repository is not one the installation covers — it was removed from it,
   * deleted, or never in it. There is no repository table to consult, so this
   * is what GitHub's own refusal becomes.
   */
  REPOSITORY_NOT_IN_INSTALLATION: {
    code: 'GITHUB_010',
    message: 'That repository is not covered by this GitHub installation',
    httpStatus: 404,
  },
  /**
   * The install redirect did not carry a state this console minted for this
   * person in this workspace — missing, expired, already used, or someone
   * else's. One code for all of them: telling them apart is a probing oracle.
   * 400 rather than 403: the caller is authorized, the request is just not a
   * continuation of an install they started.
   */
  INSTALL_STATE_REJECTED: {
    code: 'GITHUB_011',
    message: 'The GitHub installation was not started from this workspace',
    httpStatus: 400,
  },
  /**
   * Acting in someone's name needs their own GitHub user token, and there is
   * none: never connected, sealed under a replaced key, or revoked on GitHub.
   * Connecting GitHub again stores a new one.
   */
  USER_NOT_CONNECTED: {
    code: 'GITHUB_012',
    message: 'Connect GitHub again to review and merge in your name',
    httpStatus: 409,
  },
  /** Also one in a repository the installation does not cover. */
  PULL_REQUEST_NOT_FOUND: {
    code: 'GITHUB_013',
    message: 'Pull request not found',
    httpStatus: 404,
  },
  /**
   * GitHub would not merge it: a required review or check, a conflict, or a
   * branch rule. Nothing is retried in anyone's name; the pull request waits.
   */
  MERGE_REFUSED: {
    code: 'GITHUB_014',
    message: 'GitHub would not merge this pull request yet',
    httpStatus: 409,
  },
  /**
   * GitHub's rate limit stopped the call — primary or secondary — or an earlier
   * answer already said to wait, and GitHub was not asked again. A 429 with
   * `Retry-After` and `retryAfterSeconds`; nothing is retried behind the caller's back.
   */
  RATE_LIMITED: {
    code: 'GITHUB_015',
    message: "GitHub's rate limit was reached; try again shortly",
    httpStatus: 429,
  },
  /** Also one in a repository the installation does not cover, or a number that is a pull request. */
  ISSUE_NOT_FOUND: {
    code: 'GITHUB_016',
    message: 'Issue not found',
    httpStatus: 404,
  },
  /**
   * GitHub refused this repository's issues: the App was registered before it
   * asked for Issues, an owner has not accepted the new permission on the
   * installation yet, or the person cannot write to the repository.
   */
  ISSUES_FORBIDDEN: {
    code: 'GITHUB_017',
    message: "GitHub refused access to this repository's issues",
    httpStatus: 403,
  },
  /**
   * GitHub did not accept a token a person added or checked again: mistyped,
   * revoked, expired, or awaiting an organisation owner's approval. Nothing is
   * stored from a token GitHub refused. Also one checked again that this server
   * can no longer open (`GITHUB_USER_TOKEN_KEY` was replaced), which is left as it is.
   */
  TOKEN_REFUSED: {
    code: 'GITHUB_018',
    message: 'GitHub did not accept this token',
    httpStatus: 422,
  },
  /** Also one that belongs to somebody else: the id is not confirmed. */
  TOKEN_NOT_FOUND: {
    code: 'GITHUB_019',
    message: 'GitHub token not found',
    httpStatus: 404,
  },
  /** A person's token labels are unique, so the picker can tell them apart. */
  TOKEN_LABEL_TAKEN: {
    code: 'GITHUB_020',
    message: 'You already have a token with that label',
    httpStatus: 409,
  },
  /**
   * Tokens are sealed under `GITHUB_USER_TOKEN_KEY`; without it nothing can be
   * kept, so the routes that would keep or open one answer this.
   */
  TOKENS_NOT_CONFIGURED: {
    code: 'GITHUB_021',
    message: 'GitHub tokens are not configured on this server',
    httpStatus: 503,
  },
  /**
   * Reviewing, commenting, merging and review sessions on a repository read
   * through the person's own tokens are done on GitHub: the tokens are
   * for reading, and sessions clone through the App.
   */
  READ_ONLY_REPOSITORY: {
    code: 'GITHUB_022',
    message: 'This repository is read through your token; act on it on GitHub',
    httpStatus: 409,
  },
  /**
   * No token of the person's that GitHub still accepts and this server can open
   * reads this repository: none ever did, the one that did was removed, refused,
   * expired or sealed under a `GITHUB_USER_TOKEN_KEY` since replaced, or a pin
   * names a token that does not open it.
   */
  NO_TOKEN_FOR_REPOSITORY: {
    code: 'GITHUB_023',
    message: 'None of your GitHub tokens opens this repository',
    httpStatus: 404,
  },
} as const satisfies Record<string, ErrorDefinition>;
