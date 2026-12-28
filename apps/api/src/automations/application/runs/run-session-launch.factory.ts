import type { CommandProps } from '@oppenheimer/backend-ddd';
import { SESSION_EFFORTS } from '@oppenheimer/shared';
import { isCodingAgentId } from '@oppenheimer/shared/agents';
import { AUTOMATION_PLACE_RULES, isVendorPlace } from '@oppenheimer/shared/automations';
import { CreateSessionCommand } from '../../../sessions/commands/create-session/create-session.command';
import { StartCloudSessionCommand } from '../../../sessions/commands/start-cloud-session/start-cloud-session.command';
import type { AutomationEntity } from '../../domain/automation.entity';
import type { RunSessionLaunch } from '../../domain/automation.types';
import type { RunCheckout } from '../../domain/runs/run-launch.policy';
import { AutomationAgentUnsupportedError } from '../automation-errors.factory';
import { sessionTargetOf } from '../session-target.policy';

/**
 * The session a run starts, in its create route's own words, read off the
 * revision's place (`AUTOMATION_PLACE_RULES`): a place with no host is
 * launched at its vendor; a place whose host only starts the session is
 * New session's `cloud` create, which takes no permission or effort; a
 * place whose host runs it is the ordinary create with the revision's
 * launch. Each takes the repository and branch the event decided and the
 * composed prompt.
 */
export function toSessionLaunch(
  automation: AutomationEntity,
  checkout: RunCheckout,
  prompt: string,
): RunSessionLaunch {
  const { projectId, revision } = sessionTargetOf(automation);
  const repository = {
    installationId: checkout.repository.installationId,
    githubRepoId: Number(checkout.repository.githubRepoId),
    ...(checkout.baseBranch ? { baseBranch: checkout.baseBranch } : {}),
  };
  const model = revision.model ? { model: revision.model } : {};
  if (isVendorPlace(revision.place)) {
    return {
      kind: 'vendor',
      input: { provider: revision.place, projectId, checkout: repository, prompt, ...model },
    };
  }
  // An agent this build no longer knows, as before places; the host is the
  // type's half of what CHK_automation_revision_place_host already holds.
  if (!isCodingAgentId(revision.agent) || !revision.hostId) {
    // A refusal the dispatcher records as a skip, not a fault to retry.
    throw new AutomationAgentUnsupportedError({
      detail: `Automation ${automation.id} names an agent this build does not know`,
    });
  }
  const common = {
    hostId: revision.hostId,
    agent: revision.agent,
    projectId,
    checkouts: [repository],
    prompt,
  };
  if (AUTOMATION_PLACE_RULES[revision.place].host === 'starts') {
    return { kind: 'host', input: { ...common, cloud: true, launch: model } };
  }
  const effort = SESSION_EFFORTS.find((known) => known === revision.effort);
  return {
    kind: 'host',
    input: {
      ...common,
      launch: { ...model, permission: revision.permission, ...(effort ? { effort } : {}) },
    },
  };
}

/**
 * The command that starts a launch, as the automation's owner: the one
 * place a launch's kind chooses between a host's create and a vendor's.
 */
export function toLaunchCommand(
  launch: RunSessionLaunch,
  props: Omit<CommandProps<CreateSessionCommand>, 'input'>,
): CreateSessionCommand | StartCloudSessionCommand {
  return launch.kind === 'vendor'
    ? new StartCloudSessionCommand({ ...props, input: launch.input })
    : new CreateSessionCommand({ ...props, input: launch.input });
}

/** The command that records what a vendor launch already started; null for a host's, which is never lost. */
export function toRecoveryCommand(
  launch: RunSessionLaunch,
  props: Omit<CommandProps<CreateSessionCommand>, 'input'>,
): StartCloudSessionCommand | null {
  return launch.kind === 'vendor'
    ? new StartCloudSessionCommand({ ...props, input: launch.input, recoverOnly: true })
    : null;
}
