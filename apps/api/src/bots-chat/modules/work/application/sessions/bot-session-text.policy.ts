import { CODING_AGENTS } from '@oppenheimer/shared/agents';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import { clippedForCard } from '../../../../domain/tools/bot-tool-text.policy';
import type { NamedSession } from '../../domain/sessions/bot-session-decision.policy';
import { launchPhrase } from '../../domain/sessions/bot-session-launch.policy';
import { repositoryOf, type StartSessionInput, sessionAgentOf } from './bot-session-plan.policy';

/**
 * A session tool's call as the line on the Needs input card, for the person
 * who allows it. An answer's line is `decisionAnswerSummary`'s, since it can
 * refuse, and a cloud session's is `cloudSessionSummary`'s.
 */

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
  const from = input.base_branch && !input.folder ? ` from ${input.base_branch}` : '';
  const hearBack = input.watch === false ? '' : ', and hear back when it ends';
  const hidden = input.hidden ? ', hidden from your sidebar' : '';
  return `Start ${CODING_AGENTS[agent].label}${how} on ${hostName ?? 'no host yet'}${placePhrase(input, project)}${from}${hidden}${hearBack}: ${clippedForCard(input.task)}`;
}

function placePhrase(input: StartSessionInput, project: ProjectEntity | null): string {
  if (input.folder) return ` in ${input.folder}`;
  const repository = project ? repositoryOf(project, input.repository) : null;
  if (repository) return ` in ${repository}`;
  return input.project_id ? ` in project ${input.project_id}` : '';
}

/** The Needs input card's line for `send_to_session`: "Tell the session "Fix login": run the tests again". */
export function promptSummary(input: { text: string }, session: NamedSession): string {
  return `Tell the session "${session.name}": ${clippedForCard(input.text)}`;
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
