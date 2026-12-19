import {
  type AnswerSessionDecisionDto,
  type CreateSessionDto,
  createSessionSchema,
  type SessionDecision,
  type SessionGroup,
} from '@oppenheimer/shared';
import {
  CODING_AGENT_IDS,
  CODING_AGENTS,
  type CodingAgentId,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import type { ProjectEntity } from '../projects/domain/project.entity';
import { isLiveTurn, type SessionTurnFold } from '../sessions/domain/session-turn.policy';
import { promptText } from './domain/bot-prompt-text.policy';
import { launchPhrase, planBotSessionLaunch } from './domain/bot-session-launch.policy';
import type { SessionWaitView } from './domain/bot-session-wait.policy';
import { cut } from './domain/bot-tool-text.policy';

/**
 * How `sessions_start`'s input becomes a session to create: the host (the one
 * named, the project's default, the bot's home
 * host), the repository (the one named, or the project's default) or a folder,
 * the branch it starts from, how the agent is launched (model, effort,
 * permission: everything the composer's foot row offers), and the body the sessions' own schema accepts; or, when one is missing or
 * wrong, the sentence that tells the model what to ask. Pure.
 */
export interface StartSessionInput {
  task: string;
  project_id?: string;
  repository?: string;
  folder?: string;
  host_id?: string;
  agent?: CodingAgentId;
  /** A catalog id or a model's name ("Opus 5.5"); the CLI's own default when omitted. */
  model?: string;
  effort?: SessionEffort;
  /** `auto` when omitted (`BOT_SESSION_PERMISSION`). */
  permission?: SessionPermission;
  /** The branch the session's branch is created from; the repository's base branch when omitted. */
  base_branch?: string;
  name?: string;
  /** Start it hidden from the console's sidebar; shown when omitted. */
  hidden?: boolean;
  /** Subscribe the bot to it; true when omitted. */
  watch?: boolean;
}

export function planSession(
  input: StartSessionInput,
  project: ProjectEntity | null,
  homeHostId: string | null,
): { body: CreateSessionDto; hostId: string } | { refusal: string } {
  if (!input.folder && !project) {
    return {
      refusal:
        sessionPlaceRefusal(input) ??
        promptText('sessions/tools.plan-session-refusal-give-project-id'),
    };
  }
  const hostId = sessionHostId(input, project, homeHostId);
  if (!hostId) {
    return {
      refusal: promptText('sessions/tools.launch-no-host'),
    };
  }
  if (input.folder && input.base_branch) {
    return {
      refusal: promptText('sessions/tools.launch-folder-takes-no-branch'),
    };
  }
  const picked = input.folder ? null : pickRepository(project as ProjectEntity, input.repository);
  if (picked && 'reason' in picked) return { refusal: picked.reason };
  const agent = sessionAgentOf(input, project);
  const launch = planBotSessionLaunch(agent, input);
  if ('refusal' in launch) return { refusal: launch.refusal };
  const checkout =
    picked && input.base_branch ? { ...picked, baseBranch: input.base_branch } : picked;
  const parsed = createSessionSchema.safeParse({
    hostId,
    agent,
    projectId: project?.id,
    name: input.name,
    prompt: input.task,
    launch: launch.launch,
    ...(input.hidden ? { hidden: true } : {}),
    ...(input.folder
      ? { folder: input.folder }
      : { checkouts: [checkout], cwdGithubRepoId: checkout?.githubRepoId }),
  });
  return parsedPlan(parsed, hostId, promptText('sessions/tools.plan-session'));
}

function parsedPlan(
  parsed: ReturnType<typeof createSessionSchema.safeParse>,
  hostId: string,
  check: string,
): { body: CreateSessionDto; hostId: string } | { refusal: string } {
  if (!parsed.success) return { refusal: invalidBodyRefusal(parsed.error.issues, check) };
  return { body: parsed.data, hostId };
}

/** Why a body the sessions' schema rejected was not started, naming each field as the tool's input does. */
export function invalidBodyRefusal(
  issues: readonly { path: readonly PropertyKey[] }[],
  check: string,
): string {
  const fields = issues.map((issue) => toolField(issue.path.map(String).join('.')));
  return promptText('sessions/tools.invalid-body-refusal', {
    value: [...new Set(fields)].join(', '),
    check,
  });
}

/**
 * The session body's fields that `sessions_start`'s input names otherwise, so
 * a refusal names the field the model wrote: it never sees `prompt`.
 */
const TOOL_FIELD_OF: Readonly<Record<string, keyof StartSessionInput>> = {
  prompt: 'task',
  hostId: 'host_id',
  projectId: 'project_id',
  'checkouts.0.baseBranch': 'base_branch',
};

/** A rejected field of the session's body, as the tool's input names it. */
function toolField(path: string): string {
  return TOOL_FIELD_OF[path] ?? (path || 'input');
}

/** How much of the task a Needs input card shows. */
const TASK_IN_SUMMARY_MAX = 200;

/** The host a `sessions_start` call runs on: the one named, the project's default, the home host. */
export function sessionHostId(
  input: Pick<StartSessionInput, 'host_id'>,
  project: ProjectEntity | null,
  homeHostId: string | null,
): string | null {
  return input.host_id ?? project?.defaultHostId ?? homeHostId;
}

/**
 * The Needs input card's line for a `sessions_start` call: "Start Claude Code
 * (Opus 5.5, high effort) on build-02 in acme/xrp-mobile, and hear back when it ends: Fix the
 * failing test", the task cut to fit. `hostName` is the host as the owner sees it, or null when none is set.
 */
export function sessionSummary(
  input: StartSessionInput,
  project: ProjectEntity | null,
  hostName: string | null,
): string {
  const agent = sessionAgentOf(input, project);
  const launch = launchPhrase(agent, input);
  const how = launch ? ` (${launch})` : '';
  const repository = project && !input.folder ? repositoryOf(project, input.repository) : null;
  const where = input.folder
    ? ` in ${input.folder}`
    : repository
      ? ` in ${repository}`
      : input.project_id
        ? ` in project ${input.project_id}`
        : '';
  const from = input.base_branch && !input.folder ? ` from ${input.base_branch}` : '';
  const hearBack = input.watch === false ? '' : ', and hear back when it ends';
  const hidden = input.hidden ? ', hidden from your sidebar' : '';
  return `Start ${CODING_AGENTS[agent].label}${how} on ${hostName ?? 'no host yet'}${where}${from}${hidden}${hearBack}: ${clippedTask(input.task)}`;
}

/** Why the launch a `sessions_start` call asks for cannot start, or null when the agent takes it. */
export function sessionLaunchRefusal(
  input: StartSessionInput,
  project: ProjectEntity | null,
): string | null {
  const launch = planBotSessionLaunch(sessionAgentOf(input, project), input);
  return 'refusal' in launch ? launch.refusal : null;
}

/**
 * Why a `sessions_start` call names nowhere to work (no project_id and no
 * folder), or null when it names one. Read off the input alone, so it holds
 * before any card and before any lookup: no project is ever picked for the
 * call, and the words tell the model how to call again in the same turn.
 */
export function sessionPlaceRefusal(
  input: Pick<StartSessionInput, 'project_id' | 'folder' | 'repository'>,
): string | null {
  if (input.project_id || input.folder) return null;
  return input.repository
    ? promptText('sessions/tools.plan-session-refusal-repository-needs-project', {
        repository: input.repository,
      })
    : promptText('sessions/tools.plan-session-refusal-give-project-id');
}

/** The agent a `sessions_start` call runs: the one named, the project's default, Claude Code. */
function sessionAgentOf(
  input: Pick<StartSessionInput, 'agent'>,
  project: ProjectEntity | null,
): CodingAgentId {
  const id = input.agent ?? project?.defaultAgent;
  return CODING_AGENT_IDS.find((known) => known === id) ?? 'claude-code';
}

/** A task in one line, cut to fit a card. */
export function clippedTask(text: string): string {
  const task = text.replace(/\s+/g, ' ').trim();
  return task.length > TASK_IN_SUMMARY_MAX ? `${task.slice(0, TASK_IN_SUMMARY_MAX - 1)}…` : task;
}

/** The repository a call names, or the project's default; null when it has none. */
export function repositoryOf(project: ProjectEntity, name: string | undefined): string | null {
  const repositories = project.repositories;
  const chosen = name
    ? repositories.find((repo) => repo.repositoryFullName.toLowerCase() === name.toLowerCase())
    : (repositories.find((repo) => repo.isDefault) ?? repositories[0]);
  return chosen?.repositoryFullName ?? null;
}

/** The project's repository to check out: the one named, or its default. */
export function pickRepository(
  project: ProjectEntity,
  name: string | undefined,
): { installationId: string; githubRepoId: number; baseBranch: string } | { reason: string } {
  const repositories = project.repositories;
  const chosen = name
    ? repositories.find((repo) => repo.repositoryFullName.toLowerCase() === name.toLowerCase())
    : (repositories.find((repo) => repo.isDefault) ?? repositories[0]);
  if (!chosen) {
    const names = repositories.map((repo) => repo.repositoryFullName).join(', ') || 'none';
    return {
      reason: name
        ? promptText('sessions/tools.project-lacks-repository', {
            name,
            names,
          })
        : promptText('sessions/tools.project-has-no-repository'),
    };
  }
  return {
    installationId: chosen.installationId,
    githubRepoId: Number(chosen.githubRepoId),
    baseBranch: chosen.baseBranch,
  };
}

/**
 * What the console's dot says about a session (`SessionGroup`), in words a
 * model can act on: the same group the person sees beside it in the sidebar.
 */
export const SESSION_GROUP_PHRASES: Readonly<Record<SessionGroup, string>> = {
  working: 'the agent is at work',
  'waiting-on-you': promptText('sessions/tools.session-group-phrases-waiting-on-you'),
  'ready-for-review': promptText('sessions/tools.session-group-phrases-ready-for-review'),
  landing: promptText('sessions/tools.session-group-phrases-landing'),
  idle: promptText('sessions/tools.session-group-phrases-idle'),
  resolved: 'closed',
};

/** The pending decision of a session, as lines a bot reads before answering it. */
export function describeDecision(decision: SessionDecision): string[] {
  if (decision.kind === 'permission') {
    return [
      promptText('sessions/tools.describe-decision', { id: decision.id, title: decision.title }),
      ...(decision.detail ? [`  about: ${cut(decision.detail, 500)}`] : []),
      ...decision.options.map((option, index) => `  option ${index}: ${option.label}`),
    ];
  }
  return [
    `- waiting on ${decision.questions.length === 1 ? 'a question' : `${decision.questions.length} questions`} (decision ${decision.id}):`,
    ...decision.questions.flatMap((question, index) => [
      `  question ${index}${question.multiSelect ? ' (several may be picked)' : ''}: ${question.question}`,
      ...question.options.map(
        (option, pick) =>
          `    pick ${pick}: ${option.label}${option.description ? ` (${cut(option.description, 120)})` : ''}`,
      ),
    ]),
  ];
}

/** How much of a prompt or an answer a Needs input card shows. */
const WORDS_IN_SUMMARY_MAX = 200;

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > WORDS_IN_SUMMARY_MAX ? `${flat.slice(0, WORDS_IN_SUMMARY_MAX - 1)}…` : flat;
}

/** The session as a card names it. */
interface NamedSession {
  id: string;
  name: string;
  pendingDecision: SessionDecision | null;
}

/** The Needs input card's line for `send_to_session`: "Tell the session "Fix login": run the tests again". */
export function promptSummary(input: { text: string }, session: NamedSession): string {
  return `Tell the session "${session.name}": ${clip(input.text)}`;
}

/**
 * The Needs input card's line for `close_session`: "Close the session "Fix login"
 * (id) and remove its worktree", saying so when unpushed work goes with it.
 */
export function closeSummary(
  session: Pick<NamedSession, 'id' | 'name'>,
  acceptUnpushedWork: boolean,
): string {
  const loss = acceptUnpushedWork ? ', even with work never pushed' : '';
  return `Close the session "${session.name}" (${session.id}) and remove its worktree${loss}`;
}

/** What a stop or a close asked, and whether it is already done or waits on the host. */
export interface SessionActionOutcome {
  verb: SessionActionVerb;
  sessionId: string;
  hints: readonly string[];
  /** Done here, with no host to wait for (a cloud session's close). */
  doneHere: boolean;
}

export type SessionActionVerb = 'stop' | 'restart' | 'close';

/**
 * Each verb's answers, one per outcome. An offline host is told apart by
 * what it is owed: a close is kept and sent again when the host comes back,
 * a stop is not, so the bot is told to try again rather than promised a stop
 * that never comes.
 */
const SESSION_ACTION_ANSWERS: Readonly<
  Record<SessionActionVerb, Record<'done' | 'sent' | 'offline', (id: string) => string>>
> = {
  stop: {
    done: (id) => `Session ${id} is stopped.`,
    sent: (id) => promptText('sessions/tools.session-action-answers-stop-sent', { id }),
    offline: (id) => promptText('sessions/tools.session-action-answers-stop-offline', { id }),
  },
  restart: {
    done: (id) => `Session ${id} is restarted.`,
    sent: (id) => promptText('sessions/tools.session-action-answers-restart-sent', { id }),
    offline: (id) => promptText('sessions/tools.session-action-answers-restart-offline', { id }),
  },
  close: {
    done: (id) => `Session ${id} is closed.`,
    sent: (id) => promptText('sessions/tools.session-action-answers-close-sent', { id }),
    offline: (id) => promptText('sessions/tools.session-action-answers-close-offline', { id }),
  },
};

/** `stop_session`'s, `restart_session`'s and `close_session`'s answer: done, sent, or owed to an offline host. */
export function sessionActionAnswer(outcome: SessionActionOutcome): string {
  const answers = SESSION_ACTION_ANSWERS[outcome.verb];
  const kind = outcome.doneHere
    ? 'done'
    : outcome.hints.includes('host_offline')
      ? 'offline'
      : 'sent';
  return answers[kind](outcome.sessionId);
}

/** An `answer_session` call, as its input names it. */
export interface DecisionAnswerInput {
  decision_id: string;
  answers?: { picks: number[]; other?: string }[];
  option?: number;
}

/**
 * The Needs input card's line for `answer_session`, read against what the
 * session waits on now, so the card names the options rather than their
 * indexes: "Answer "Fix login"'s permission dialog "Run pnpm test?": Yes".
 * A refusal when nothing it names is pending, or the answer does not fit.
 */
export function decisionAnswerSummary(
  input: DecisionAnswerInput,
  session: NamedSession,
): { line: string } | { refusal: string } {
  const decision = session.pendingDecision;
  if (!decision || decision.id !== input.decision_id) {
    return {
      refusal: decision
        ? promptText('sessions/tools.decision-changed', {
            id: session.id,
            id2: decision.id,
            decisionId: input.decision_id,
          })
        : promptText('sessions/tools.decision-none', {
            id: session.id,
          }),
    };
  }
  if (decision.kind === 'permission') {
    const option = input.option === undefined ? undefined : decision.options[input.option];
    if (!option) {
      return {
        refusal: promptText('sessions/tools.decision-needs-option', {
          optionsCount: String(decision.options.length - 1),
        }),
      };
    }
    return { line: `Answer "${session.name}"'s dialog "${clip(decision.title)}": ${option.label}` };
  }
  const answers = input.answers;
  if (!answers || answers.length !== decision.questions.length) {
    return {
      refusal: promptText('sessions/tools.decision-needs-answers', {
        questionsCount: String(decision.questions.length),
      }),
    };
  }
  const said = decision.questions.map((question, index) => {
    const answer = answers[index] ?? { picks: [] };
    const labels = answer.picks.map((pick) => question.options[pick]?.label ?? `option ${pick}`);
    if (answer.other?.trim()) labels.push(`"${answer.other.trim()}"`);
    return `${clip(question.question)} ${labels.join(', ') || '(nothing)'}`;
  });
  return { line: `Answer "${session.name}": ${clip(said.join('; '))}` };
}

/** An `answer_session` call as the sessions' answer: words of the bot's own trimmed, none as null. */
export function decisionAnswerOf(input: DecisionAnswerInput): AnswerSessionDecisionDto {
  return {
    id: input.decision_id,
    answers: input.answers?.map((answer) => ({
      picks: answer.picks,
      other: answer.other?.trim() || null,
    })),
    option: input.option,
  };
}

/**
 * The task a follow-up prompt lands in, from the latest as it stood before
 * the prompt: the next one, or the live one it joins (`foldTurnEvent`).
 */
export function sentTurnOf(latest: Pick<SessionTurnFold, 'seq' | 'state'> | null): number {
  if (latest && isLiveTurn(latest)) return latest.seq;
  return (latest?.seq ?? 0) + 1;
}

/**
 * How `sessions_list` reads a `group` filter. The group is derived on read
 * against the clock, so no index holds it: `resolved` is also a stored state
 * and pages like any filter; any other group is read off the `scan` newest
 * sessions and filtered here. Null when no group is asked for.
 */
export function groupScanOf(
  group: SessionGroup | undefined,
  scan: number,
): { state: 'resolved' } | { scan: number; group: SessionGroup } | null {
  if (group === undefined) return null;
  return group === 'resolved' ? { state: 'resolved' } : { scan, group };
}

/** A session as `wait_for_session` reads it: closed or not, and its latest task. */
export function waitViewOf(session: {
  isResolved: boolean;
  latestTurn: { seq: number; state: string } | null;
}): SessionWaitView {
  return { resolved: session.isResolved, latestTurn: session.latestTurn };
}

/**
 * The hint a tool that typed into a session ends with: the log entry its
 * input was recorded as, so `sessions_read` after it reads only the answer.
 * None when the command recorded none.
 */
export function readAfterHint(seq: number | undefined): string {
  return seq === undefined
    ? ''
    : ` ${promptText('sessions/tools.read-after-hint', { seq: String(seq) })}`;
}
