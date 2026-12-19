import {
  CLOUD_AGENT_PROVIDER_LABELS,
  CLOUD_AGENT_PROVIDERS,
  type CloudAgentProviderId,
  type CreateSessionDto,
  createSessionSchema,
  type StartCloudSessionDto,
  startCloudSessionSchema,
} from '@oppenheimer/shared';
import {
  CODING_AGENT_IDS,
  CODING_AGENTS,
  type CodingAgentId,
  HOST_CLOUD_AGENT_IDS,
  type HostCloudAgentId,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import type { ProjectEntity } from '../../projects/domain/project.entity';
import type { WorkSessionEntity } from '../../sessions/domain/work-session.entity';
import {
  clippedTask,
  invalidBodyRefusal,
  pickRepository,
  repositoryOf,
  type StartSessionInput,
  sessionHostId,
  sessionPlaceRefusal,
} from '../bot-session-tool.mapper';
import { promptText } from '../domain/bot-prompt-text.policy';
import { launchPhrase, planBotSessionLaunch } from '../domain/bot-session-launch.policy';

/**
 * `sessions_start` in the cloud, decided in one place: which cloud a call names,
 * whether its fields fit that cloud, the body of the command that starts it,
 * and how the bot is told what came of it. Pure, so the tool only dispatches; a
 * new cloud is a row in `CLOUD_RULES`.
 */

/**
 * The clouds a bot can start a session in: Claude Code's and Codex's, which a
 * host starts with its signed-in CLI (`HOST_CLOUD_AGENT_IDS`), and each vendor
 * the control plane launches on the owner's own key with no host
 * (`CLOUD_AGENT_PROVIDERS`). Not Antigravity's yet: New session offers it,
 * the bots' tool and its evals do not.
 */
type BotHostCloudAgent = Exclude<HostCloudAgentId, 'antigravity'>;
const BOT_HOST_CLOUD_AGENTS = HOST_CLOUD_AGENT_IDS.filter(
  (agent): agent is BotHostCloudAgent => agent !== 'antigravity',
);
export const CLOUD_SESSION_AGENTS = [...BOT_HOST_CLOUD_AGENTS, ...CLOUD_AGENT_PROVIDERS] as const;
export type CloudSessionAgent = (typeof CLOUD_SESSION_AGENTS)[number];

/**
 * The permission levels a Claude Code cloud session can start at. Not
 * `full`: Claude Code refuses to create a cloud session that bypasses
 * permissions, so offering it would only raise a card for a start that fails.
 */
export const CLOUD_SESSION_PERMISSIONS = [
  'ask',
  'auto',
] as const satisfies readonly SessionPermission[];

/** The input fields only some clouds take. */
const CLOUD_FIELDS = ['host_id', 'codex_environment', 'model', 'effort', 'permission'] as const;
type CloudField = (typeof CLOUD_FIELDS)[number];

/** What `sessions_start` takes for a cloud session. */
export interface StartCloudSessionInput {
  task: string;
  project_id: string;
  repository?: string;
  name?: string;
  agent?: CloudSessionAgent;
  host_id?: string;
  codex_environment?: string;
  /** Claude Code's: a catalog model, its name or family; Cursor's: the vendor's model id. */
  model?: string;
  /** Claude Code's only: the effort level its model offers. */
  effort?: SessionEffort;
  /** Claude Code's only: the cloud session's permission mode; its own default when omitted. */
  permission?: (typeof CLOUD_SESSION_PERMISSIONS)[number];
  /** The branch the cloud session starts from; the repository's default branch when omitted. */
  base_branch?: string;
  /** Start it hidden from the console's sidebar; shown when omitted. */
  hidden?: boolean;
}

/**
 * Each cloud, as the planner and the answers read it: a host's CLI starts
 * it (`cli`, which must be signed in there) or the control plane launches
 * it on the owner's key; what it is called; where its session lives; and
 * which of `CLOUD_FIELDS` it takes.
 */
type CloudRule = { label: string; site: string; fields: readonly CloudField[] } & (
  | { start: 'host'; cli: string }
  | { start: 'launch' }
);

const CLOUD_RULES: Readonly<Record<CloudSessionAgent, CloudRule>> = {
  'claude-code': {
    start: 'host',
    cli: 'claude',
    label: CODING_AGENTS['claude-code'].label,
    site: 'claude.ai',
    fields: ['host_id', 'model', 'effort', 'permission'],
  },
  codex: {
    start: 'host',
    cli: 'codex',
    label: CODING_AGENTS.codex.label,
    site: 'chatgpt.com/codex',
    fields: ['host_id', 'codex_environment'],
  },
  cursor: {
    start: 'launch',
    label: CLOUD_AGENT_PROVIDER_LABELS.cursor,
    site: 'cursor.com',
    fields: ['model'],
  },
};

/**
 * What a call starts: a session a host starts in its agent's cloud
 * (`CreateSessionCommand` with `cloud`, as the console's cloud place and a
 * `claude-cloud` automation), or one a vendor runs, launched on the owner's
 * key (`StartCloudSessionCommand`, as `POST /sessions/cloud`).
 */
export type CloudSessionPlan =
  | { kind: 'host'; agent: BotHostCloudAgent; hostId: string; body: CreateSessionDto }
  | { kind: 'launched'; agent: CloudAgentProviderId; body: StartCloudSessionDto };

/** The cloud a call names: Claude Code's when it names none. */
function cloudAgentOf(input: Pick<StartCloudSessionInput, 'agent'>): CloudSessionAgent {
  return input.agent ?? 'claude-code';
}

function isLaunchedCloud(agent: CloudSessionAgent): agent is CloudAgentProviderId {
  return CLOUD_RULES[agent].start === 'launch';
}

/**
 * How a call becomes the command that starts it, or the sentence that says
 * what to change: a field its cloud does not take, a repository the project
 * does not hold, no host for a cloud a host starts, or a body the sessions'
 * own schema refuses.
 */
export function planCloudSession(
  input: StartCloudSessionInput,
  project: ProjectEntity,
  homeHostId: string | null,
): CloudSessionPlan | { refusal: string } {
  const agent = cloudAgentOf(input);
  const misfit = cloudFieldRefusal(input);
  if (misfit) return { refusal: misfit };
  const picked = pickRepository(project, input.repository);
  if ('reason' in picked) return { refusal: picked.reason };
  const checkout = input.base_branch ? { ...picked, baseBranch: input.base_branch } : picked;
  const common = {
    projectId: project.id,
    name: input.name,
    prompt: input.task,
    ...(input.hidden ? { hidden: true } : {}),
  };

  if (isLaunchedCloud(agent)) {
    const parsed = startCloudSessionSchema.safeParse({
      ...common,
      provider: agent,
      checkout,
      ...(input.model === undefined ? {} : { model: input.model }),
    });
    if (!parsed.success) {
      return {
        refusal: invalidBodyRefusal(
          parsed.error.issues,
          promptText('sessions/tools.cloud-check-task-name-model'),
        ),
      };
    }
    return { kind: 'launched', agent, body: parsed.data };
  }

  const hostId = sessionHostId(input, project, homeHostId);
  if (!hostId) {
    return {
      refusal: promptText('sessions/tools.cloud-no-host', {
        label: CLOUD_RULES[agent].label,
        cli: cliOf(agent),
      }),
    };
  }
  const launch = cloudLaunchOf(agent, input);
  if ('refusal' in launch) return { refusal: launch.refusal };
  const parsed = createSessionSchema.safeParse({
    ...common,
    hostId,
    agent,
    cloud: true,
    checkouts: [checkout],
    ...(launch.launch ? { launch: launch.launch } : {}),
    ...(input.codex_environment === undefined ? {} : { codexEnvironment: input.codex_environment }),
  });
  if (!parsed.success) {
    return {
      refusal: invalidBodyRefusal(
        parsed.error.issues,
        promptText('sessions/tools.cloud-check-task-name-environment'),
      ),
    };
  }
  return { kind: 'host', agent, hostId, body: parsed.data };
}

/**
 * The launch a host's cloud session starts with: only what the call chose, so
 * a call that chose nothing starts at the cloud's own defaults, as a cloud
 * start always has (unlike `sessions_start`, nothing defaults to `auto`). The
 * model and the effort are checked against the agent's catalog, as
 * `sessions_start` checks them.
 */
function cloudLaunchOf(
  agent: BotHostCloudAgent,
  input: StartCloudSessionInput,
): { launch: CreateSessionDto['launch'] } | { refusal: string } {
  const { model, effort, permission } = input;
  if (model === undefined && effort === undefined && permission === undefined) {
    return { launch: undefined };
  }
  const planned = planBotSessionLaunch(agent, { model, effort, permission });
  if ('refusal' in planned) return planned;
  return {
    launch: {
      ...(planned.launch.model ? { model: planned.launch.model } : {}),
      ...(effort ? { effort } : {}),
      ...(permission ? { permission } : {}),
    },
  };
}

/**
 * A field the call's cloud does not take, in words that say which clouds
 * do; null when every field fits. Needs nothing but the input, so the card
 * can refuse with it even when the project cannot be read.
 */
export function cloudFieldRefusal(input: StartCloudSessionInput): string | null {
  const agent = cloudAgentOf(input);
  const misplaced = CLOUD_FIELDS.find(
    (field) => input[field] !== undefined && !CLOUD_RULES[agent].fields.includes(field),
  );
  if (!misplaced) return null;
  const takers = CLOUD_SESSION_AGENTS.filter((each) =>
    CLOUD_RULES[each].fields.includes(misplaced),
  );
  return promptText('sessions/tools.cloud-field-refusal', {
    misplaced,
    takers: takers.join(' and '),
    agent,
  });
}

/** The host a call's card names: the one that would start it, none for a launched cloud. */
export function cloudSessionHostId(
  input: StartCloudSessionInput,
  project: ProjectEntity | null,
  homeHostId: string | null,
): string | null {
  return isLaunchedCloud(cloudAgentOf(input)) ? null : sessionHostId(input, project, homeHostId);
}

/**
 * The Needs input card's line: "Start a Claude Code cloud session from
 * build-02 in acme/xrp-mobile: Fix the failing test", or, for a cloud
 * launched on the owner's key, "Start a Cursor cloud session in
 * acme/xrp-mobile, on your Cursor key: …", the task cut to fit.
 */
export function cloudSessionSummary(
  input: StartCloudSessionInput,
  project: ProjectEntity | null,
  hostName: string | null,
): string {
  const place = cloudSessionPlace(input, project, hostName);
  return `Start a ${place.label} cloud session${fromHost(place.host)} in ${place.repository}${keyPhrase(place, place.model === null ? [] : [place.model])}${launchOnCard(input)}: ${clippedTask(input.task)}`;
}

/**
 * " (Opus 5.5, high effort, auto), branch main" for a host's cloud: what
 * the call chose beyond the defaults, so the card says what will differ. A
 * launched cloud's model is already in its key phrase.
 */
function launchOnCard(input: StartCloudSessionInput): string {
  const agent = cloudAgentOf(input);
  const chosen = isLaunchedCloud(agent) ? '' : launchPhrase(agent, input);
  const how = chosen ? ` (${chosen})` : '';
  const from = input.base_branch ? `, branch ${input.base_branch}` : '';
  return `${how}${from}`;
}

/**
 * Where a call's session would run, as the card says it: the cloud's name,
 * the host that starts it (none for a cloud launched on the owner's key), the
 * repository, and for a launched cloud, that it runs on the owner's key and
 * the model.
 */
interface CloudSessionPlace {
  label: string;
  /** The host's name; null for a cloud launched on the owner's key. */
  host: string | null;
  repository: string;
  /** It runs on the owner's own key for its vendor. */
  onKey: boolean;
  model: string | null;
}

function cloudSessionPlace(
  input: StartCloudSessionInput,
  project: ProjectEntity | null,
  hostName: string | null,
): CloudSessionPlace {
  const agent = cloudAgentOf(input);
  const { label } = CLOUD_RULES[agent];
  const repository =
    (project ? repositoryOf(project, input.repository) : null) ?? `project ${input.project_id}`;
  if (isLaunchedCloud(agent)) {
    return { label, host: null, repository, onKey: true, model: input.model ?? null };
  }
  return { label, host: hostName ?? 'no host yet', repository, onKey: false, model: null };
}

/** ", on your Cursor key, model X" for a launched cloud, the models counted when several. */
function keyPhrase(
  place: Pick<CloudSessionPlace, 'label' | 'onKey'>,
  models: readonly string[],
): string {
  if (!place.onKey) return '';
  const distinct = [...new Set(models)];
  const model =
    distinct.length === 0
      ? ''
      : distinct.length === 1
        ? `, model ${distinct[0]}`
        : `, ${distinct.length} models`;
  return `, on your ${place.label} key${model}`;
}

function fromHost(host: string | null): string {
  return host === null ? '' : ` from ${host}`;
}

/**
 * What the bot is told of a session that was created but whose link
 * was not read: the call ended (its time limit, a stop) while it waited, or
 * the read failed. It exists, so it is never reported as not started.
 */
export function cloudCreatedAnswer(plan: CloudSessionPlan, sessionId: string): string {
  const rule = CLOUD_RULES[plan.agent];
  return promptText('sessions/tools.cloud-created', {
    sessionId,
    label: rule.label,
    site: rule.site,
  });
}

/**
 * What the bot is told once the command ran: `session` as it read back
 * after the wait, or null when its host was offline and nothing was waited
 * for.
 */
export function cloudStartAnswer(
  plan: CloudSessionPlan,
  sessionId: string,
  session: WorkSessionEntity | null,
): string {
  const rule = CLOUD_RULES[plan.agent];
  const from =
    plan.kind === 'host' ? ` from host ${plan.hostId}` : ` on the owner's ${rule.label} key`;
  if (!session) {
    return promptText('sessions/tools.cloud-start-answer-created-session-but', {
      sessionId,
      from,
      label: rule.label,
      site: rule.site,
    });
  }
  const link = cloudLinkOf(session);
  if (link) {
    const followUps =
      rule.start === 'host'
        ? promptText('sessions/tools.cloud-start-answer-follow-ups-answers', { site: rule.site })
        : promptText('sessions/tools.cloud-start-answer-send-session-gives');
    return promptText('sessions/tools.cloud-started', {
      label: rule.label,
      sessionId,
      from,
      link,
      site: rule.site,
      followUps,
    });
  }
  if (session.state === 'failed' || session.isResolved) {
    const hint =
      rule.start === 'host'
        ? promptText('sessions/tools.cloud-start-answer-most-often-hosts', { cli: rule.cli })
        : '';
    return promptText('sessions/tools.cloud-start-answer-session-could-start', {
      sessionId,
      from,
      label: rule.label,
      state: session.state,
      hint,
    });
  }
  return promptText('sessions/tools.cloud-starting', {
    sessionId,
    label: rule.label,
    from,
    site: rule.site,
  });
}

/**
 * A cloud session's page at its vendor, whichever kind: the id its host
 * reported (claude.ai/code for Claude Code, chatgpt.com/codex for Codex, as
 * the console's `cloudUrl`), or the page a launching vendor gave.
 * Null for a host session, and for a cloud session that has none yet.
 */
export function cloudLinkOf(session: WorkSessionEntity): string | null {
  return session.vendorUrl;
}

/** `get_session`'s line for a session's cloud half; null for a session that runs on its host. */
export function describeCloudSession(session: WorkSessionEntity): string | null {
  if (session.place !== 'cloud') return null;
  const run = session.cloudRun;
  const status = run
    ? ` (${run.status}${run.pullRequestUrl ? `, pull request ${run.pullRequestUrl}` : ''})`
    : '';
  return `- cloud session: ${cloudLinkOf(session) ?? 'no link yet'}${status}`;
}

function cliOf(agent: BotHostCloudAgent): string {
  const rule = CLOUD_RULES[agent];
  return rule.start === 'host' ? rule.cli : agent;
}

/** Where `sessions_start` runs a session: in a vendor's cloud, or on one of the owner's hosts. */
export const SESSION_START_PLACES = ['cloud', 'host'] as const;
export type SessionStartPlace = (typeof SESSION_START_PLACES)[number];

/** Every agent `sessions_start` takes: a host's agents, and each cloud's. */
export const SESSION_START_AGENTS = [
  ...new Set<CodingAgentId | CloudSessionAgent>([...CODING_AGENT_IDS, ...CLOUD_SESSION_AGENTS]),
] as [CodingAgentId | CloudSessionAgent, ...(CodingAgentId | CloudSessionAgent)[]];

/** What `sessions_start` takes, both places' fields together. */
export interface SessionStartInput
  extends Omit<StartSessionInput, 'agent'>,
    Omit<Partial<StartCloudSessionInput>, 'agent' | 'permission'> {
  task: string;
  where?: SessionStartPlace;
  agent?: CodingAgentId | CloudSessionAgent;
  permission?: SessionPermission;
}

/**
 * Where a `sessions_start` call runs, and its input as that place takes it,
 * or why it cannot run anywhere it named. A cloud session is the default:
 * the call runs on a host when it says so, or names what only a host runs (a
 * folder, an agent no cloud runs, full access).
 */
export function sessionStartOf(
  input: SessionStartInput,
):
  | { where: 'host'; input: StartSessionInput }
  | { where: 'cloud'; input: StartCloudSessionInput }
  | { refusal: string } {
  const where = input.where ?? defaultPlaceOf(input);
  const { where: _where, codex_environment, folder, agent, permission, ...shared } = input;
  if (where === 'host') {
    if (agent !== undefined && !isHostAgent(agent)) {
      return { refusal: promptText('sessions/tools.sessions-start-cloud-only-agent', { agent }) };
    }
    if (codex_environment !== undefined) {
      return { refusal: promptText('sessions/tools.sessions-start-codex-environment-on-host') };
    }
    return { where, input: { ...shared, folder, agent, permission } };
  }
  if (folder !== undefined) {
    return { refusal: promptText('sessions/tools.sessions-start-folder-in-cloud') };
  }
  if (agent !== undefined && !isCloudAgent(agent)) {
    return { refusal: promptText('sessions/tools.sessions-start-host-only-agent', { agent }) };
  }
  if (permission !== undefined && !isCloudPermission(permission)) {
    return { refusal: promptText('sessions/tools.sessions-start-full-in-cloud') };
  }
  if (!shared.project_id) {
    return {
      refusal:
        sessionPlaceRefusal(shared) ??
        promptText('sessions/tools.plan-session-refusal-give-project-id'),
    };
  }
  return {
    where,
    input: { ...shared, project_id: shared.project_id, codex_environment, agent, permission },
  };
}

function defaultPlaceOf(input: SessionStartInput): SessionStartPlace {
  if (input.folder !== undefined) return 'host';
  if (input.agent !== undefined && !isCloudAgent(input.agent)) return 'host';
  if (input.permission !== undefined && !isCloudPermission(input.permission)) return 'host';
  return 'cloud';
}

function isCloudAgent(agent: string): agent is CloudSessionAgent {
  return (CLOUD_SESSION_AGENTS as readonly string[]).includes(agent);
}

function isHostAgent(agent: string): agent is CodingAgentId {
  return (CODING_AGENT_IDS as readonly string[]).includes(agent);
}

function isCloudPermission(
  permission: SessionPermission,
): permission is (typeof CLOUD_SESSION_PERMISSIONS)[number] {
  return (CLOUD_SESSION_PERMISSIONS as readonly string[]).includes(permission);
}
