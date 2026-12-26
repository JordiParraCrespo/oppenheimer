import { type LaunchCheckout, pickProjectCheckout } from '@oppenheimer/shared/sessions';
import type {
  Bot,
  BotPage,
  Host,
  Project,
  ProjectPage,
  Repository,
  RepositoryPage,
} from './api-types';
import type { ApiClient } from './client';
import { CliError, ExitCode } from './errors';
import { everyHost, everyInstallation } from './every-page';

/**
 * Turning what a person types (`mac-studio`, `acme/app`, `Juno`) into the ids
 * the API takes. Matching is pure and exported for the tests; the lookups that
 * feed it are the thin async wrappers below.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Named {
  id: string;
  name: string;
}

/**
 * The one item an id or a name names. An id matches exactly; a name matches
 * case-insensitively, and two items with the same name are refused rather than
 * guessed between, because acting on the wrong host is worse than asking.
 */
export function pickByNameOrId<T extends Named>(
  items: readonly T[],
  needle: string,
  noun: string,
  listCommand: string,
): T {
  const wanted = needle.trim();
  if (UUID.test(wanted)) {
    const byId = items.find((item) => item.id === wanted);
    if (byId) return byId;
  }
  const lower = wanted.toLowerCase();
  const byName = items.filter((item) => item.name.toLowerCase() === lower);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    throw new CliError(
      `${byName.length} ${noun}s are called "${wanted}".`,
      ExitCode.USAGE,
      `Pass the id instead (\`${listCommand}\`).`,
    );
  }
  throw new CliError(
    `No ${noun} "${wanted}".`,
    ExitCode.NOT_FOUND,
    `\`${listCommand}\` lists them.`,
  );
}

/** A repository as a session or an automation names it, and the project that holds it, if one does. */
export type CheckoutRef = LaunchCheckout & { projectId?: string };

/**
 * The repository `owner/name` names among a project's, or the project's
 * default one when no name is given (`pickProjectCheckout`, which the MCP
 * server picks with too); refused when the project has no such repository.
 */
export function pickProjectRepository(project: Project, fullName?: string): CheckoutRef {
  const found = pickProjectCheckout(project.repositories, fullName);
  if (!found) {
    throw new CliError(
      fullName
        ? `Project "${project.name}" has no repository ${fullName}.`
        : `Project "${project.name}" has no repositories.`,
      ExitCode.USAGE,
      'Pass --repo owner/name, or add the repository to the project in the console.',
    );
  }
  return { ...found, projectId: project.id };
}

/** The first project holding `owner/name`, preferring a named one over Unassigned. */
export function findRepositoryInProjects(
  projects: readonly Project[],
  fullName: string,
): CheckoutRef | null {
  const lower = fullName.toLowerCase();
  const holders = projects.filter((project) =>
    project.repositories.some(
      (repository) => repository.repositoryFullName.toLowerCase() === lower,
    ),
  );
  const project = holders.find((holder) => !holder.isUnassigned) ?? holders[0];
  return project ? pickProjectRepository(project, fullName) : null;
}

export async function resolveHost(client: ApiClient, needle: string): Promise<Host> {
  const hosts = await everyHost(client);
  return pickByNameOrId(hosts, needle, 'host', 'opp hosts list');
}

/** The largest page `GET /projects` and `GET /bots` answer. */
const PAGE_SIZE = 100;
/** How far a walk of the projects goes: ten thousand, far past any workspace's. */
const PROJECT_PAGES_MAX = 100;

/** The projects a walk read, and how many the API holds for the same filter. */
export interface ProjectWalk {
  projects: Project[];
  total: number;
}

/**
 * Every project the filter keeps, newest first, read page after page up to
 * {@link PROJECT_PAGES_MAX}: `total` above `projects.length` says the walk
 * stopped short, which a caller that lists says out loud.
 */
export async function everyProject(
  client: ApiClient,
  query: { q?: string; includeArchived?: boolean } = {},
): Promise<ProjectWalk> {
  const projects: Project[] = [];
  const seen = new Set<string>();
  let total = 0;
  let cursor: string | undefined;
  for (let page = 0; page < PROJECT_PAGES_MAX; page += 1) {
    const answer = await client.get<ProjectPage>('/projects', {
      query: {
        ...(query.q ? { q: query.q } : {}),
        ...(query.includeArchived ? { includeArchived: 'true' } : {}),
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      },
    });
    total = answer.meta.total;
    for (const project of answer.data) {
      if (!seen.has(project.id)) {
        seen.add(project.id);
        projects.push(project);
      }
    }
    if (!answer.meta.nextCursor) break;
    cursor = answer.meta.nextCursor;
  }
  return { projects, total };
}

/**
 * The project an id or a name names. An id is read by id; a name is searched
 * for on the API (`q` matches inside names, so the exact one is among the
 * answers) and then matched whole, so the workspace's size never hides it.
 */
export async function resolveProject(client: ApiClient, needle: string): Promise<Project> {
  const wanted = needle.trim();
  if (UUID.test(wanted)) {
    try {
      return await client.get<Project>(`/projects/${wanted}`);
    } catch (error) {
      if (!(error instanceof CliError) || error.exitCode !== ExitCode.NOT_FOUND) throw error;
    }
  }
  const { projects } = await everyProject(client, { q: wanted });
  return pickByNameOrId(projects, wanted, 'project', 'opp projects list');
}

/** How far a walk of the bots goes: ten thousand, far past any workspace's. */
const BOT_PAGES_MAX = 100;

/**
 * Every bot whose name holds `q` (every bot without it), in the Employees
 * order, page after page up to {@link BOT_PAGES_MAX}: `total` above
 * `bots.length` says the walk stopped short, which a caller that lists says
 * out loud. A reorder between two pages can push a bot onto the next: it is
 * listed once.
 */
export async function everyBot(
  client: ApiClient,
  q?: string,
): Promise<{ bots: Bot[]; total: number }> {
  const bots: Bot[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (let page = 1; page <= BOT_PAGES_MAX; page += 1) {
    const answer = await client.get<BotPage>('/bots', {
      query: { ...(q ? { q } : {}), page, limit: PAGE_SIZE },
    });
    total = answer.meta.total;
    for (const bot of answer.data) {
      if (!seen.has(bot.id)) {
        seen.add(bot.id);
        bots.push(bot);
      }
    }
    if (page >= answer.meta.totalPages) break;
  }
  return { bots, total };
}

/**
 * The bot an id or a name names: the API is searched for the name (`q`
 * matches inside names, so the exact one is among the answers), then it is
 * matched whole, so the workspace's size never hides it.
 */
export async function resolveBot(client: ApiClient, needle: string): Promise<Bot> {
  const wanted = needle.trim();
  if (UUID.test(wanted)) {
    try {
      return await client.get<Bot>(`/bots/${wanted}`);
    } catch (error) {
      if (!(error instanceof CliError) || error.exitCode !== ExitCode.NOT_FOUND) throw error;
    }
  }
  const { bots } = await everyBot(client, wanted);
  return pickByNameOrId(bots, wanted, 'bot', 'opp bots list');
}

/**
 * How many pages of one installation's search for a full name are read: the
 * search keeps the names that hold it, so the one that is it is almost always
 * on the first.
 */
const REPOSITORY_PAGES_MAX = 10;

/** The repository named exactly `fullName` among those one installation grants, searched on the API. */
async function findInstallationRepository(
  client: ApiClient,
  installationId: string,
  fullName: string,
): Promise<Repository | undefined> {
  const wanted = fullName.toLowerCase();
  for (let page = 1; page <= REPOSITORY_PAGES_MAX; page += 1) {
    const answer = await client.get<RepositoryPage>(
      `/installations/${installationId}/repositories`,
      { query: { q: fullName, page, limit: PAGE_SIZE } },
    );
    const found = answer.data.find((repository) => repository.fullName.toLowerCase() === wanted);
    if (found || page >= answer.meta.totalPages) return found;
  }
  return undefined;
}

/**
 * Where `owner/name` comes from: a project that holds it, else any connected
 * GitHub App installation that grants it (asked of GitHub live, so it is the
 * slower path and only taken when no project knows the repository).
 */
export async function resolveRepository(
  client: ApiClient,
  fullName: string,
  base?: string,
): Promise<CheckoutRef> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(fullName)) {
    throw new CliError(`"${fullName}" is not owner/name.`, ExitCode.USAGE);
  }
  // `q` matches a project's repositories too, so this reads only their holders.
  const { projects } = await everyProject(client, { q: fullName });
  const fromProject = findRepositoryInProjects(projects, fullName);
  if (fromProject) return { ...fromProject, baseBranch: base ?? fromProject.baseBranch };

  const owner = fullName.split('/')[0].toLowerCase();
  const installations = (await everyInstallation(client)).filter(
    (installation) => !installation.suspendedAt,
  );
  // The installation on the repository's owner first: it is almost always the one.
  installations.sort(
    (a, b) =>
      Number(b.accountLogin.toLowerCase() === owner) -
      Number(a.accountLogin.toLowerCase() === owner),
  );
  for (const installation of installations) {
    const found = await findInstallationRepository(client, installation.id, fullName);
    if (found) {
      return {
        installationId: installation.id,
        githubRepoId: found.githubRepoId,
        baseBranch: base ?? found.defaultBranch,
        fullName: found.fullName,
      };
    }
  }
  throw new CliError(
    `No connected GitHub installation grants ${fullName}.`,
    ExitCode.NOT_FOUND,
    'Install the GitHub App on it from the console (Settings → GitHub), or check the spelling.',
  );
}
