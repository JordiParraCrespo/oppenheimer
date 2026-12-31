import { z } from 'zod';
import { PAGINATION } from '../constants/index.js';
import { githubInstallationIdSchema } from './primitives.js';
import { uuidSchema } from './scalars.js';

/**
 * GitHub App installation shapes. There is no repository schema and no
 * repository table: the installation *is* the allowlist and GitHub answers it,
 * so the picker lists repositories live and a checkout records the ids it took.
 */

/**
 * The nonce the API mints for one GitHub App install: base64url, so it rides a
 * query string untouched and never contains the `.` the console's walk prefix
 * is split on.
 */
export const installStateSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

/**
 * `POST /installations`.
 *
 * The field is `githubInstallationId`, not `installationId`: this is GitHub's
 * own numeric id from the App redirect, not the UUID of our own row
 * (`./primitives` says why the two never share a name).
 *
 * `code` is not optional plumbing: it is the only proof the caller can see the
 * installation they are claiming. Without it a forged id would hand them
 * one-hour tokens to another account's repositories, so the handler exchanges
 * the OAuth code, calls `GET /user/installations`, verifies, and discards it.
 * There is no fallback.
 *
 * `state` is the other half. The code proves which GitHub account can see the
 * installation; the state proves this console user started this install. It
 * is the nonce `POST /installations/install-state` minted, single use and
 * bound to the caller and the workspace — without it, a callback URL someone
 * else stopped halfway would connect their installation to whoever opened it.
 */
export const connectInstallationSchema = z.object({
  githubInstallationId: githubInstallationIdSchema,
  /** The OAuth code GitHub attaches to the same redirect. Never stored. */
  code: z.string().min(1),
  /** The install state, nonce only: the console strips its walk prefix first. */
  state: installStateSchema,
});

export type ConnectInstallationDto = z.infer<typeof connectInstallationSchema>;

/**
 * A person's own GitHub tokens, for repositories the App will never be
 * installed on. What kind a token is GitHub's prefix says: `github_pat_`
 * fine-grained, `ghp_` classic.
 */
export const GITHUB_TOKEN_KINDS = ['fine_grained', 'classic', 'other'] as const;
export type GithubTokenKind = (typeof GITHUB_TOKEN_KINDS)[number];

/** The name a person gives a token so the picker can tell them apart. */
export const githubTokenLabelSchema = z.string().trim().min(1).max(80);

/** `POST /github/tokens`. The token is asked of GitHub before anything is kept, and never returned. */
export const addGithubTokenSchema = z.object({
  label: githubTokenLabelSchema,
  token: z
    .string()
    .trim()
    .min(20)
    .max(255)
    .regex(/^[A-Za-z0-9_]+$/, 'A GitHub token is letters, digits and underscores'),
});
export type AddGithubTokenDto = z.infer<typeof addGithubTokenSchema>;

/** `PATCH /github/tokens/:id`. */
export const renameGithubTokenSchema = z.object({ label: githubTokenLabelSchema });
export type RenameGithubTokenDto = z.infer<typeof renameGithubTokenSchema>;

/** `PUT /github/tokens/pins/:githubRepoId`: which of the caller's tokens reads the repository. */
export const pinGithubTokenSchema = z.object({ tokenId: uuidSchema });
export type PinGithubTokenDto = z.infer<typeof pinGithubTokenSchema>;

/** A page of an installation's repositories when the reader asks for no other size. */
export const INSTALLATION_REPOSITORIES_PAGE_SIZE = 50;
/** A page of a repository's branches when the reader asks for no other size. */
export const BRANCHES_PAGE_SIZE = 100;
/** The furthest page of GitHub's own listings that a reader may ask for. */
export const GITHUB_LISTING_PAGE_MAX = 10_000;
/** The longest `q` the repository and branch listings take: a full name is at most this long. */
export const INSTALLATION_REPOSITORIES_QUERY_MAX = 200;
/** The most repositories `ids` names in one read: the ones a picker already holds. */
export const REPOSITORY_IDS_MAX = 50;

const listingQ = z
  .string()
  .transform((value) => value.replaceAll('\u0000', ''))
  .pipe(z.string().trim().max(INSTALLATION_REPOSITORIES_QUERY_MAX))
  .optional();

/**
 * `GET /installations/:id/repositories`: one page of what the installation
 * covers, in GitHub's order. `q` keeps the repositories whose full name holds
 * the term, case-insensitive and literally; `ids` (GitHub's repository ids,
 * comma-separated) keeps only those, for a picker that holds one off the page.
 */
export const listInstallationRepositoriesQuerySchema = z.object({
  q: listingQ,
  ids: z
    .preprocess(
      (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
      z.array(z.coerce.number<number>().int().positive()).min(1).max(REPOSITORY_IDS_MAX),
    )
    .optional(),
  page: z.coerce.number<number>().int().min(1).max(GITHUB_LISTING_PAGE_MAX).default(1),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .default(INSTALLATION_REPOSITORIES_PAGE_SIZE),
});

export type ListInstallationRepositoriesQueryDto = z.infer<
  typeof listInstallationRepositoriesQuerySchema
>;

/**
 * `GET /installations/:id/repositories/:githubRepoId/branches`: one page of
 * the branches, the default first and the rest in GitHub's order. `q` keeps
 * those whose name holds the term, case-insensitive and literally.
 */
export const listRepositoryBranchesQuerySchema = z.object({
  q: listingQ,
  page: z.coerce.number<number>().int().min(1).max(GITHUB_LISTING_PAGE_MAX).default(1),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .default(BRANCHES_PAGE_SIZE),
});

export type ListRepositoryBranchesQueryDto = z.infer<typeof listRepositoryBranchesQuerySchema>;
