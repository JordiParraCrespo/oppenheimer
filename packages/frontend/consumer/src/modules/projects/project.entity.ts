import type { CodingAgentId } from '@oppenheimer/shared/agents';

/**
 * One repository a project holds: whether every new session clones it, and
 * what those sessions branch from.
 */
export interface ProjectRepository {
  id: string;
  installationId: string;
  /** GitHub's id as the API sends it — a string, because the column is a bigint — the same type a checkout holds. */
  githubRepoId: string;
  fullName: string;
  isDefault: boolean;
  baseBranch: string;
}

/**
 * A project: the body of work a session is listed under, and what New session
 * is prefilled with when it is picked.
 *
 * It is metadata: a session's directory and branch never name it, so a session
 * moves between projects freely. `slug` is a stable handle that never changes;
 * `name` is free — except the Unassigned project's, the one every workspace has
 * for sessions that name none, which also cannot be deleted. Its `name` is the
 * API's English spelling: the console shows it under its translated name.
 */
export class ProjectEntity {
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly slug: string,
    public readonly isUnassigned: boolean,
    public readonly defaultHostId: string | null,
    public readonly defaultAgent: CodingAgentId | null,
    public readonly repositories: ProjectRepository[],
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
  ) {}

  /** The repositories every new session of the project clones, in the order listed. */
  get defaultRepositories(): ProjectRepository[] {
    return this.repositories.filter((repository) => repository.isDefault);
  }

  /** Each repository's own name, comma-separated: `xrp-mobile` for `acme/xrp-mobile`. */
  get shortName(): string {
    return this.repositories.map((repository) => shortName(repository.fullName)).join(', ');
  }
}

/**
 * The project ids `ids` names that `walked` does not hold, sorted, each once:
 * the ones a list grouped by project reads by id (`useProjectsByIds`).
 */
export function missingProjectIds(
  ids: Iterable<string>,
  walked: readonly { id: string }[],
): string[] {
  const held = new Set(walked.map((row) => row.id));
  return [...new Set(ids)].filter((id) => !held.has(id)).sort();
}

/** The `xrp-mobile` of `acme/xrp-mobile`. */
export function shortName(fullName: string): string {
  return fullName.split('/').pop() ?? fullName;
}

/** What the project dialog sends: one row per repository it ticked. */
export interface ProjectRepositoryInput {
  installationId: string;
  githubRepoId: number;
  isDefault: boolean;
  /** What sessions branch from; the repository's own default when nobody picked another. */
  baseBranch: string;
}

export interface CreateProjectInput {
  name: string;
  repositories: ProjectRepositoryInput[];
  defaultHostId?: string | null;
  defaultAgent?: CodingAgentId | null;
}

/** Every field optional: only the given ones change, `null` clears a default. */
export interface UpdateProjectInput {
  name?: string;
  repositories?: ProjectRepositoryInput[];
  defaultHostId?: string | null;
  defaultAgent?: CodingAgentId | null;
}

/** What narrows a read of the projects list, and where it starts. */
export interface ProjectListFilter {
  /** A name, or a repository's `owner/repo`, the API matches literally. */
  q?: string;
  /** The search matched the console's label for the Unassigned project: keep it too. */
  unassigned?: boolean;
  /** Only the projects with these slugs; `unassigned` names the Unassigned project too. */
  slugs?: readonly string[];
  /** Only these projects. */
  ids?: readonly string[];
  /** The previous page's `next`; the first page without it. */
  cursor?: string;
  /** Projects per page; the API's default without it. */
  limit?: number;
}

/** One page of projects, how many the search keeps in all, and the next page's cursor. */
export interface ProjectPage {
  items: ProjectEntity[];
  total: number;
  next: string | null;
}

/** Every project a walk read, and why it ended before the last page (`null` when it did not). */
export interface ProjectWalk {
  items: ProjectEntity[];
  stoppedShort: Error | null;
}
