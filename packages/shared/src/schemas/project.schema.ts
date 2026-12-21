import { z } from 'zod';
import { PAGINATION } from '../constants/index.js';
import {
  codingAgentSchema,
  displayNameSchema,
  githubRepoIdSchema,
  gitRefSchema,
  installationIdSchema,
} from './primitives.js';

/**
 * A project is a **saved scope a person creates**: the repositories its
 * sessions usually work on, the base each one branches from, which of them are
 * offered by default, and the host and agent a new session starts with. Every
 * workspace also has one Unassigned project, where a session that names none is
 * listed; it cannot be renamed or archived. The defaults are offered, never
 * applied: a session chooses its own repositories, and they need not be in its
 * project at all.
 *
 * `slug` is in no request body: it is the project's stable handle, derived once
 * from its first name and never reissued. A project is metadata; nothing on a
 * host is named after it.
 */

/** How many repositories one project may hold. The dialog shows them all at once. */
export const MAX_PROJECT_REPOSITORIES = 20;

/**
 * One repository a project holds.
 *
 * `installationId` is **our row's UUID**; `githubRepoId` is GitHub's number. The
 * name is not accepted: the API asks GitHub for it on every write and keeps a
 * display snapshot, because GitHub owns what a repository is called.
 */
export const projectRepositoryInputSchema = z.object({
  installationId: installationIdSchema,
  githubRepoId: githubRepoIdSchema,
  baseBranch: gitRefSchema,
  isDefault: z.boolean(),
});

export type ProjectRepositoryInputDto = z.infer<typeof projectRepositoryInputSchema>;

/**
 * The repository list as a whole. It is replaced as a set on every write, in the
 * order given, so "a default whenever there is a repository, no repository
 * twice" hold after every call rather than after the last of several. It may be
 * empty: a project is a place for tasks, memory and sessions before it is a set
 * of repositories, and a folder or terminal session needs none.
 */
export const projectRepositoriesSchema = z
  .array(projectRepositoryInputSchema)
  .max(MAX_PROJECT_REPOSITORIES)
  .refine(
    (repositories) =>
      repositories.length === 0 || repositories.some((repository) => repository.isDefault),
  )
  .refine(
    (repositories) =>
      new Set(repositories.map((repository) => repository.githubRepoId)).size ===
      repositories.length,
  );

const projectFields = {
  name: displayNameSchema,
  repositories: projectRepositoriesSchema,
  /** A host the caller can use. Null clears it. A suggestion, never a grant. */
  defaultHostId: z.string().uuid().nullable(),
  /** An agent from the catalog. Null clears it. */
  defaultAgent: codingAgentSchema.nullable(),
};

/** `POST /projects`. Name and repositories are required (the list may be empty); the defaults are not. */
export const createProjectSchema = z.object({
  name: projectFields.name,
  repositories: projectFields.repositories,
  defaultHostId: projectFields.defaultHostId.optional(),
  defaultAgent: projectFields.defaultAgent.optional(),
});

export type CreateProjectDto = z.infer<typeof createProjectSchema>;

/**
 * `PATCH /projects/{id}`. Every field optional, so a name-only caller keeps
 * working; an absent field is left as it is, and `null` clears a default.
 */
export const updateProjectSchema = z.object({
  name: projectFields.name.optional(),
  repositories: projectFields.repositories.optional(),
  defaultHostId: projectFields.defaultHostId.optional(),
  defaultAgent: projectFields.defaultAgent.optional(),
});

export type UpdateProjectDto = z.infer<typeof updateProjectSchema>;

/** The projects a page lists unless it asks for another number. */
export const PROJECTS_PAGE_SIZE = 50;

/** The longest search the projects list takes. */
export const PROJECTS_QUERY_MAX = 200;

/** The most slugs `GET /projects` reads at once: a view's `?project=` picks. */
export const PROJECT_SLUGS_MAX = 50;

/** The most ids `GET /projects` reads at once: one page of them. */
export const PROJECT_IDS_MAX = 100;

/** No slug the API derives is longer. */
const PROJECT_SLUG_MAX = 60;

/** A `true`/`false` query flag, read as itself: `z.coerce.boolean()` reads `false` as true. */
const queryFlag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

/**
 * `GET /projects`: one page of the workspace's projects, newest first.
 *
 * Archived projects are left out by default: a retired project's slug stays
 * claimed for ever so it is never reissued, which means the listing would
 * otherwise grow monotonically with rows nobody can put work in.
 * `includeArchived` asks for the history too.
 *
 * `q` keeps the projects whose name, or one of whose repositories' `owner/repo`,
 * holds the term, case-insensitive and literally. The Unassigned project
 * matches by the label the reader sees, which only the console knows: it
 * resolves that label and sends `unassigned`. `slugs` (comma-separated) keeps
 * only the projects with those slugs, the Unassigned project too when one of
 * them is `unassigned`, which is how the console names it in an address:
 * a view reads the projects its address picks without walking the list.
 * `ids` (comma-separated) keeps only those projects: the ones a read names
 * by id that the walk of the list may not reach.
 * `cursor` is the previous page's `meta.nextCursor`, for the page after it.
 */
export const listProjectsQuerySchema = z.object({
  includeArchived: queryFlag,
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(PROJECTS_QUERY_MAX))
    .optional(),
  unassigned: queryFlag,
  slugs: z
    .preprocess(
      (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
      z.array(z.string().trim().min(1).max(PROJECT_SLUG_MAX)).min(1).max(PROJECT_SLUGS_MAX),
    )
    .optional(),
  ids: z
    .preprocess(
      (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
      z.array(z.string().trim().uuid()).min(1).max(PROJECT_IDS_MAX),
    )
    .optional(),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(PAGINATION.MAX_LIMIT).default(PROJECTS_PAGE_SIZE),
});

export type ListProjectsQueryDto = z.infer<typeof listProjectsQuerySchema>;
