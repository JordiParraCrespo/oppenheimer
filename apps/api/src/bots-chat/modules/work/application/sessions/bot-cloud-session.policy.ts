import {
  CLOUD_AGENT_PROVIDER_LABELS,
  CLOUD_AGENT_PROVIDERS,
  type CloudAgentProviderId,
  type CreateSessionDto,
  createSessionSchema,
  type HostId,
  type ProjectId,
  type SessionId,
  type StartCloudSessionDto,
  startCloudSessionSchema,
  type TaskId,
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
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { BOT_TOOL_PLACES } from '../../../../domain/approvals/bot-tool-permission.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { clippedForCard } from '../../../../domain/tools/bot-tool-text.policy';
import {
  launchPhrase,
  planBotSessionLaunch,
} from '../../domain/sessions/bot-session-launch.policy';
import {
  invalidBodyRefusal,
  pickRepository,
  repositoryOf,
  type StartSessionInput,
  sessionHostId,
  sessionPlaceRefusal,
} from './bot-session-plan.policy';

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
  project_id: ProjectId;
  repository?: string;
  name?: string;
  agent?: CloudSessionAgent;
  host_id?: HostId;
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
  | { kind: 'host'; agent: BotHostCloudAgent; hostId: HostId; body: CreateSessionDto }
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
  homeHostId: HostId | null,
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
  homeHostId: HostId | null,
): HostId | null {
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
  return `Start a ${place.label} cloud session${fromHost(place.host)} in ${place.repository}${keyPhrase(place, place.model === null ? [] : [place.model])}${launchOnCard(input)}: ${clippedForCard(input.task)}`;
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
  return `, on your ${place.label} key${modelPhrase([...new Set(models)])}`;
}

function modelPhrase(distinct: readonly string[]): string {
  if (distinct.length === 0) return '';
  return distinct.length === 1 ? `, model ${distinct[0]}` : `, ${distinct.length} models`;
}

function fromHost(host: string | null): string {
  return host === null ? '' : ` from ${host}`;
}

/** The fewest sessions a `sessions_start` batch takes: one session is a single start. */
export const CLOUD_SESSIONS_MIN = 2;

/** The most sessions one `sessions_start` batch starts: one card the owner can still read. */
export const CLOUD_SESSIONS_MAX = 10;

/**
 * The longest a batch waits for its sessions' links, in seconds. An approved
 * call runs under a minute's limit (`BotApprovedCallResolver`), and every
 * start of a batch waits at once, so the wait stays under it with room to
 * answer.
 */
export const CLOUD_SESSIONS_WAIT_MAX_SECONDS = 45;

/** How much of a session's name or task one line of the batch's card keeps. */
const BATCH_ITEM_LABEL_MAX = 48;

/** One session of a `sessions_start` batch, as its card and its answer read it. */
export interface CloudSessionsItem {
  input: StartCloudSessionInput;
  project: ProjectEntity | null;
  hostName: string | null;
}

/**
 * A session's short name in a batch: the name the call gave it, else its
 * task, cut on code points so an emoji is never split.
 */
export function cloudSessionsItemLabel(input: StartCloudSessionInput): string {
  const text = (input.name ?? input.task).replace(/\s+/g, ' ').trim();
  const points = Array.from(text);
  return points.length > BATCH_ITEM_LABEL_MAX
    ? `${points.slice(0, BATCH_ITEM_LABEL_MAX - 1).join('')}…`
    : text;
}

/**
 * How finely a batch's card names where its sessions run: each host,
 * repository and model, then each host with a count of repositories, then
 * only the cloud and the key with counts of hosts, repositories and models
 * (at most one group per cloud and key, so it always fits). The cloud and the vendor key are
 * named at every level, so a card never hides which entries spend the
 * owner's key.
 */
const PLACE_DETAIL = ['repository', 'host', 'cloud'] as const;

/**
 * Where a batch's sessions run, as one phrase per place with the entries it
 * holds, at a level of `PLACE_DETAIL`.
 */
function batchPlaces(
  places: readonly CloudSessionPlace[],
  detail: (typeof PLACE_DETAIL)[number],
): { label: string; rest: string; numbers: number[] }[] {
  const groups = new Map<string, { place: CloudSessionPlace; members: number[] }>();
  places.forEach((place, index) => {
    const key = [
      place.label,
      String(place.onKey),
      detail === 'cloud' ? '' : (place.model ?? ''),
      detail === 'cloud' ? '' : (place.host ?? ''),
      detail === 'repository' ? place.repository : '',
    ].join('\u0000');
    const group = groups.get(key) ?? { place, members: [] };
    group.members.push(index);
    groups.set(key, group);
  });
  const counted = (values: readonly string[], one: (value: string) => string, many: string) => {
    const distinct = [...new Set(values)];
    return distinct.length === 1
      ? one(distinct[0] as string)
      : ` ${many.replace('#', String(distinct.length))}`;
  };
  return [...groups.values()].map(({ place, members }) => {
    const of = members.map((index) => places[index] as CloudSessionPlace);
    const hosts = of.map((each) => each.host).filter((host): host is string => host !== null);
    const where =
      (hosts.length === 0 ? '' : counted(hosts, (host) => ` from ${host}`, 'from # hosts')) +
      counted(
        of.map((each) => each.repository),
        (repository) => ` in ${repository}`,
        'in # repositories',
      );
    const models = of.map((each) => each.model).filter((model): model is string => model !== null);
    return {
      label: place.label,
      rest: `${where}${keyPhrase(place, models)}`,
      numbers: members.map((i) => i + 1),
    };
  });
}

/**
 * The Needs input card's line for a batch, within `max` characters (the
 * card's stored limit): where the sessions run first, as finely as fits
 * (`PLACE_DETAIL`), so a host or a vendor key is never cut off ("Start 3
 * Claude Code cloud sessions from build-02 in acme/app", or each place with
 * the entries it holds), then as many of the sessions' names as fit, the rest
 * counted. The whole call, every task in full, is folded under the card.
 */
export function cloudSessionsSummary(items: readonly CloudSessionsItem[], max: number): string {
  const places = items.map(({ input, project, hostName }) =>
    cloudSessionPlace(input, project, hostName),
  );
  const headAt = (detail: (typeof PLACE_DETAIL)[number]) => {
    const groups = batchPlaces(places, detail);
    const [only] = groups;
    if (groups.length === 1 && only) {
      return `Start ${items.length} ${only.label} cloud sessions${only.rest}`;
    }
    return `Start ${items.length} cloud sessions: ${groups
      .map(({ label, rest, numbers }) => `${label}${rest} (${numbers.join(', ')})`)
      .join('; ')}`;
  };
  // Room after the places for at least "…: N more", so the count is never cut either.
  const roomForCount = `: ${items.length} more`.length;
  const heads = PLACE_DETAIL.map(headAt);
  const head =
    heads.find((each) => Array.from(each).length + roomForCount <= max) ??
    (heads[heads.length - 1] as string);
  const names = items.map(({ input }, index) => `${index + 1}. ${cloudSessionsItemLabel(input)}`);
  let line = `${head}:`;
  for (const [index, name] of names.entries()) {
    const left = names.length - index - 1;
    const rest = left > 0 ? `; and ${left} more` : '';
    const next = `${line}${index === 0 ? ' ' : '; '}${name}`;
    if (Array.from(`${next}${rest}`).length > max) {
      return `${line}${index === 0 ? ' ' : '; and '}${names.length - index} more`;
    }
    line = next;
  }
  return line;
}

/** How much of a failed start's reason one line of a batch's answer keeps. */
const BATCH_REASON_MAX = 100;

/** How much of a session's name one line of a batch's answer keeps. */
const BATCH_ANSWER_LABEL_MAX = 40;

/**
 * One session of a batch as its answer says it, in one short line: its link
 * and id, or where it stands without one. Short because an approved call's
 * whole answer is stored in `BOT_APPROVAL_RESULT_MAX` characters, and ten of
 * the single start's answers would not fit: what is cut there never reaches
 * the bot. `session` is the read after the wait: null for an offline host,
 * undefined when the wait was cut short.
 */
export function cloudBatchLine(
  number: number,
  input: StartCloudSessionInput,
  sessionId: SessionId,
  session: WorkSessionEntity | null | undefined,
): string {
  const label = `${number}. ${clipPoints(cloudSessionsItemLabel(input), BATCH_ANSWER_LABEL_MAX)}`;
  const link = session ? cloudLinkOf(session) : null;
  if (session === null) {
    return `${label}: ${promptText('sessions/tools.sessions-start-batch-line-offline', { sessionId })}`;
  }
  if (link) {
    return `${label}: ${promptText('sessions/tools.sessions-start-batch-line-started', { link, sessionId })}`;
  }
  if (session && (session.state === 'failed' || session.isResolved)) {
    return `${label}: ${promptText('sessions/tools.sessions-start-batch-line-failed', { sessionId, state: session.state })}`;
  }
  return `${label}: ${promptText('sessions/tools.sessions-start-batch-line-starting', { sessionId })}`;
}

/** A batch's line for an entry whose start was refused or threw, its reason kept short. */
export function cloudBatchFailedLine(
  number: number,
  input: StartCloudSessionInput,
  reason: string,
): string {
  const label = `${number}. ${clipPoints(cloudSessionsItemLabel(input), BATCH_ANSWER_LABEL_MAX)}`;
  return `${label}: ${promptText('sessions/tools.sessions-start-batch-failed', {
    reason: clipPoints(reason, BATCH_REASON_MAX),
  })}`;
}

/** A batch's line for an entry the call never began, being stopped first. */
export function cloudBatchNotReachedLine(number: number, input: StartCloudSessionInput): string {
  const label = `${number}. ${clipPoints(cloudSessionsItemLabel(input), BATCH_ANSWER_LABEL_MAX)}`;
  return `${label}: ${promptText('sessions/tools.sessions-start-batch-not-reached')}`;
}

/**
 * A batch's whole answer: the header, a line per entry, and what the watches
 * said, once when every watch said the same (the usual case), else beside
 * nothing and listed per session number.
 */
export function cloudBatchAnswer(
  lines: readonly string[],
  watched: readonly (string | null)[],
): string {
  const header = promptText('sessions/tools.sessions-start-batch-header', {
    count: String(lines.length),
  });
  const said = [...new Set(watched.filter((each): each is string => each !== null))];
  const watches =
    said.length <= 1
      ? said
      : watched.flatMap((each, index) => (each === null ? [] : [`${index + 1}: ${each}`]));
  return [header, ...lines, ...watches].join('\n');
}

function clipPoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length > max ? `${points.slice(0, max - 1).join('')}…` : text;
}

/**
 * What the bot is told of a session that was created but whose link
 * was not read: the call ended (its time limit, a stop) while it waited, or
 * the read failed. It exists, so it is never reported as not started.
 */
export function cloudCreatedAnswer(plan: CloudSessionPlan, sessionId: SessionId): string {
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
  sessionId: SessionId,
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
export const SESSION_START_PLACES = BOT_TOOL_PLACES.sessions_start.places;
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

/**
 * The fields of one start that a batch takes in each entry or not at all:
 * none of them may sit beside `sessions`, so a batch never half-reads a
 * field meant for one session.
 */
const ONE_START_FIELDS = [
  'task',
  'project_id',
  'repository',
  'folder',
  'host_id',
  'agent',
  'model',
  'effort',
  'permission',
  'base_branch',
  'codex_environment',
  'name',
  'task_id',
  'hidden',
] as const;

/** A `sessions_start` call as given: one session's fields, or `sessions` for several in the cloud. */
export interface SessionStartCall extends Omit<SessionStartInput, 'task'> {
  task?: string;
  sessions?: StartCloudSessionInput[];
  task_id?: TaskId;
  wait_seconds?: number;
}

/**
 * Whether a `sessions_start` call starts one session or a batch of cloud
 * sessions on one card, as `start_cloud_sessions` did, or why it starts
 * neither: a batch runs in the cloud only, takes each session's fields in its
 * entry, and waits at most `CLOUD_SESSIONS_WAIT_MAX_SECONDS`.
 */
export function sessionStartFormOf(
  input: SessionStartCall,
):
  | { form: 'one'; input: SessionStartInput }
  | { form: 'batch'; entries: StartCloudSessionInput[] }
  | { refusal: string } {
  const { sessions, task } = input;
  if (sessions === undefined) {
    if (task === undefined)
      return { refusal: promptText('sessions/tools.sessions-start-needs-task') };
    return { form: 'one', input: { ...input, task } };
  }
  if (input.where === 'host') {
    return { refusal: promptText('sessions/tools.sessions-start-batch-on-host') };
  }
  const beside = ONE_START_FIELDS.find((field) => input[field] !== undefined);
  if (beside) {
    return { refusal: promptText('sessions/tools.sessions-start-batch-beside', { field: beside }) };
  }
  if (input.wait_seconds !== undefined && input.wait_seconds > CLOUD_SESSIONS_WAIT_MAX_SECONDS) {
    return {
      refusal: promptText('sessions/tools.sessions-start-batch-wait', {
        waitMax: String(CLOUD_SESSIONS_WAIT_MAX_SECONDS),
      }),
    };
  }
  return { form: 'batch', entries: sessions };
}

/**
 * Where a `sessions_start` call runs, as its card stores it (`where`): a
 * batch in the cloud, one session where `sessionStartOf` puts it.
 */
export function sessionStartPlaceOf(
  input: SessionStartCall,
): { where: SessionStartPlace } | { refusal: string } {
  const form = sessionStartFormOf(input);
  if ('refusal' in form) return form;
  if (form.form === 'batch') return { where: 'cloud' };
  const start = sessionStartOf(form.input);
  return 'refusal' in start ? start : { where: start.where };
}
