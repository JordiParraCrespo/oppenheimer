import type {
  AgentOption,
  ChipSelectOption,
  RepositoryOption,
} from '@oppenheimer/design-system-web';
import {
  type BranchEntity,
  type CloudAgentModel,
  type CloudAgentStatusEntity,
  cannotStartCloud,
  DEFAULT_HOST_CLOUD_AGENT,
  type HostEntity,
  type ProjectEntity,
  type RepositoryEntity,
  repositoryKey,
  shortName,
} from '@oppenheimer/frontend-consumer';
import {
  CODING_AGENT_IDS,
  CODING_AGENTS,
  type CodingAgentId,
  type HostCloudAgentId,
  isHostCloudAgent,
} from '@oppenheimer/shared/agents';
import {
  CLOUD_AGENT_LABELS,
  CLOUD_PROVIDER_AGENT,
  type CloudAgentId,
  type CloudAgentProviderId,
} from '@oppenheimer/shared/schemas/cloud-agent';
import { type SessionPlace } from '@oppenheimer/shared/schemas/session';

// Entities in, option shapes out. Nothing here renders, and nothing here
// fetches: this is the one place that knows both the console's vocabulary and
// the design system's, so a picker cannot drift from what the API answered.

/**
 * The rows a picker's search leaves: the label, the second line and the hidden
 * keywords, matched on the trimmed, lower-cased term, as `ChipSelect` matches.
 */
export function filterOptions<T extends ChipSelectOption>(
  options: readonly T[],
  term: string,
): T[] {
  if (!term) return [...options];
  return options.filter((option) =>
    `${option.label} ${option.description ?? ''} ${option.keywords ?? ''}`
      .toLowerCase()
      .includes(term),
  );
}

/** A host row of the place chip: the option, and whether the machine is reachable now. */
export type PlaceHost = ChipSelectOption & { online: boolean };

/**
 * A host row of the Claude Code row's Start from pane: a host row whose line
 * says what starting from it means, and whether it can.
 */
export type StartFromHost = PlaceHost & { disabled: boolean };

/**
 * A row of the place chip's Cloud tab for a cloud a host starts: its agent,
 * the host it would start from (null greys it out), and its Start from pane.
 */
export interface HostCloudRow {
  agent: HostCloudAgentId;
  host: PlaceHost | null;
  startFrom: StartFromHost[];
}

/** A cloud row of the place chip: the vendor, the agent it runs, and whether the reader has a key. */
export type PlaceCloud = ChipSelectOption & {
  value: CloudAgentProviderId;
  agent: CloudAgentId;
  connected: boolean;
};

/**
 * The vendors a cloud session can run on, as the place chip's Cloud rows: the
 * vendor's name and, under it, whose key it runs on, or the word for a vendor
 * with no key yet. None when this server keeps no keys (`configured`).
 */
export function toCloudOptions(
  status: CloudAgentStatusEntity | undefined,
  labels: { connect: string },
): PlaceCloud[] {
  if (!status?.configured) return [];
  return status.providers.map((provider) => ({
    value: provider.id,
    agent: CLOUD_PROVIDER_AGENT[provider.id],
    connected: provider.connected,
    label: provider.label,
    description: provider.connected
      ? (provider.accountEmail ?? provider.keyName ?? undefined)
      : labels.connect,
  }));
}

/**
 * The vendor's own default model, as the engine button names it: Cursor's
 * `default` ("Auto"), which a launch sends as no model at all.
 */
export const CLOUD_DEFAULT_MODEL = 'default';

/**
 * A cloud agent as the engine button's tab: its own default first, then the
 * models the vendor lists for the reader. Null when the reader cannot run it
 * (no key, or a server that keeps none), so its tab is not drawn.
 */
export function toCloudAgentOption(
  provider: CloudAgentProviderId,
  status: CloudAgentStatusEntity | undefined,
  models: readonly CloudAgentModel[],
  labels: { auto: string },
): AgentOption | null {
  if (!status?.configured) return null;
  const agent = CLOUD_PROVIDER_AGENT[provider];
  return {
    id: agent,
    label: CLOUD_AGENT_LABELS[agent],
    models: [
      { value: CLOUD_DEFAULT_MODEL, label: labels.auto },
      ...models.map((model) => ({ value: model.id, label: model.label })),
    ],
  };
}

/**
 * A host that is offline is shown and selectable rather than hidden: the
 * session is recorded and the work is owed to that machine the moment its
 * runner dials in, which is a real thing to want and is what `host_offline`
 * on the create response means. The second line says so.
 */
export function toHostOptions(
  hosts: readonly HostEntity[],
  labels: { offline: string },
): PlaceHost[] {
  return hosts.map((host) => ({
    value: host.id,
    online: host.online,
    label: host.name,
    description: host.online ? host.summary : `${host.summary} · ${labels.offline}`,
    keywords: host.hostname ?? undefined,
  }));
}

/** A host cloud's words in New session, under `sessions.new.where.<key>`. */
function whereCopy<K extends 'claudeCloud' | 'codexCloud' | 'antigravityCloud'>(key: K) {
  return {
    /** Its row under Cloud, and its Start from pane's way back. */
    label: `sessions.new.where.${key}.label`,
    /** The place chip once it is picked ("Codex cloud"). */
    place: `sessions.new.where.${key}.place`,
    from: `sessions.new.where.${key}.from`,
    noHost: `sessions.new.where.${key}.noHost`,
    startFrom: `sessions.new.where.${key}.startFrom`,
    cannot: `sessions.new.where.${key}.cannot`,
  } as const;
}

/**
 * Every word the console says about a cloud a host starts, per agent: its
 * row, its Start from pane and the place chip (`where`), and the pane of a
 * session started there (`pane`: whose cloud it is, where its status comes
 * from, where it opens, how its work comes back to a terminal; the link and
 * the command themselves are the session's, `cloudUrl` and
 * `teleportCommand`). A new host-started agent is one entry here.
 */
const HOST_CLOUDS = {
  'claude-code': {
    where: whereCopy('claudeCloud'),
    pane: {
      eyebrow: 'sessions.cloud.eyebrow',
      statusSource: 'sessions.cloud.statusSource',
      open: 'sessions.cloud.open',
      teleport: 'sessions.cloud.teleport',
    },
  },
  codex: {
    where: whereCopy('codexCloud'),
    pane: {
      eyebrow: 'sessions.cloud.codex.eyebrow',
      statusSource: 'sessions.cloud.codex.statusSource',
      open: 'sessions.cloud.codex.open',
      teleport: 'sessions.cloud.codex.teleport',
    },
  },
  antigravity: {
    where: whereCopy('antigravityCloud'),
    pane: {
      eyebrow: 'sessions.cloud.antigravity.eyebrow',
      statusSource: 'sessions.cloud.antigravity.statusSource',
      open: 'sessions.cloud.antigravity.open',
      teleport: 'sessions.cloud.antigravity.teleport',
    },
  },
} as const satisfies Record<
  HostCloudAgentId,
  { where: ReturnType<typeof whereCopy>; pane: Record<string, string> }
>;

/** A host cloud's words; an agent with no cloud of its own reads as Claude Code's, the first. */
export function hostCloudCopy(agent: string) {
  return HOST_CLOUDS[isHostCloudAgent(agent) ? agent : DEFAULT_HOST_CLOUD_AGENT];
}

/**
 * The words for a place on the place chip: a host's cloud is named for the
 * agent it runs ("Codex cloud"), every other place for itself.
 */
export function placeLabelKey(place: SessionPlace, agent: CodingAgentId | null) {
  return place === 'cloud' && isHostCloudAgent(agent)
    ? hostCloudCopy(agent).where.place
    : (`sessions.new.where.${place}.label` as const);
}

/** Why `host` cannot start `agent`'s cloud; null when it can. */
function startRefusal(
  host: HostEntity,
  agent: HostCloudAgentId,
  labels: { offline: string; cannot: string },
): string | null {
  if (!host.online) return labels.offline;
  return cannotStartCloud(host, agent) ? labels.cannot : null;
}

/**
 * A cloud row's Start from pane: every host, the ones that cannot start
 * `agent`'s cloud disabled and saying why — offline, or a runner the API says
 * cannot — rather than hidden. For Claude Code, one that can names the
 * claude.ai account it is signed in as, which is the account the session runs
 * on: two accounts are two hosts to pick between.
 */
export function toStartFromOptions(
  hosts: readonly HostEntity[],
  agent: HostCloudAgentId,
  labels: { offline: string; cannot: string },
): StartFromHost[] {
  return hosts.map((host) => {
    const reason = startRefusal(host, agent, labels);
    const account = agent === 'claude-code' ? host.details.claudeAccount : null;
    return {
      value: host.id,
      label: host.name,
      keywords: host.hostname ?? undefined,
      online: host.online,
      disabled: reason !== null,
      description: reason ?? account ?? host.summary,
    };
  });
}

/**
 * The repositories of every connected installation, as the repository chip's
 * rows, with the branches of the ones already picked.
 *
 * Branches arrive per repository and only for the selected ones, so an
 * unselected row carries none: the picker only opens a branch pane for a row
 * that is selected, and it falls back to `defaultBranch` until the read lands.
 */
export function toRepositoryOptions(
  repositories: readonly { repository: RepositoryEntity; installationId: string }[],
  branches: ReadonlyMap<number, readonly BranchEntity[]>,
  labels: { archived: string },
): RepositoryOption[] {
  return repositories.map(({ repository, installationId }) => ({
    id: repositoryKey({ installationId, githubRepoId: repository.githubRepoId }),
    name: repository.name,
    description: repository.archived ? labels.archived : repository.fullName,
    keywords: repository.fullName,
    defaultBranch: repository.defaultBranch,
    branches: (branches.get(repository.githubRepoId) ?? []).map((branch) => ({
      value: branch.name,
    })),
  }));
}

/**
 * The agents, as the engine button's two panes.
 *
 * The catalog is the source: an agent with no models is picked outright and
 * the button names the agent, which is exactly the case the plain terminal is
 * in.
 */
function toAgentOptions(): AgentOption[] {
  return CODING_AGENT_IDS.map((id) => ({
    id,
    label: CODING_AGENTS[id].label,
    models: CODING_AGENTS[id].models.map((model) => ({
      value: model.id,
      label: model.label,
      legacy: model.legacy,
    })),
  }));
}

/**
 * The engine button's tabs: every agent a host runs, then the vendor's cloud
 * agent when the reader holds its key. In a host's cloud, the agents whose
 * own cloud a host starts (Claude Code, Codex) alone.
 */
export function toEngineAgents(hostCloud: boolean, cloudAgent: AgentOption | null): AgentOption[] {
  const agents = toAgentOptions();
  if (hostCloud) return agents.filter((option) => isHostCloudAgent(option.id));
  return cloudAgent ? [...agents, cloudAgent] : agents;
}

/**
 * The projects, as the project chip's rows: the name, and under it the
 * repositories every new session clones — or the word for a project that
 * holds none.
 */
export function toProjectOptions(
  projects: readonly ProjectEntity[],
  labels: { noRepositories: string; unassigned: string },
): ChipSelectOption[] {
  // Unassigned first: it is where work that names no project goes.
  const ordered = [
    ...projects.filter((project) => project.isUnassigned),
    ...projects.filter((project) => !project.isUnassigned),
  ];
  return ordered.map((project) => {
    const defaults = project.defaultRepositories.map((repository) =>
      shortName(repository.fullName),
    );
    return {
      value: project.id,
      label: project.isUnassigned ? labels.unassigned : project.name,
      description: defaults.length ? defaults.join(' · ') : labels.noRepositories,
      keywords: project.repositories.map((repository) => repository.fullName).join(' '),
    };
  });
}
