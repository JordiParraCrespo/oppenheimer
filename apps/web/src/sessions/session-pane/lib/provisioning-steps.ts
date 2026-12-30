import type { Step } from '@oppenheimer/design-system-web';
import type { SessionStartProgress, SessionStartStep } from '@oppenheimer/frontend-consumer';
import { SESSION_START_STEPS } from '@oppenheimer/shared/protocol';
import type { TFunction } from 'i18next';

export interface ProvisioningContext {
  host: string;
  /** The row's `host_offline` hint: the start is waiting on a machine that is away. */
  hostOffline: boolean;
  repo: string;
  branch: string;
  agent: string;
  /** The host's reason for a failed start, once the log carries it. */
  failure: string | null;
  /**
   * A folder session's folder, as shown: nothing is cloned and no branch is
   * made, so the start is the host, opening the folder, and the agent.
   */
  folder?: string | null;
  /** The blank terminal: its last step starts a shell, not an agent. */
  shell?: boolean;
  /** A host-started cloud session: the agent starts in its vendor's cloud, not in tmux. */
  cloud?: boolean;
  /**
   * A cloud session whose host clones nothing (Codex, Antigravity): only the
   * host and agent steps run, so clone and worktree are omitted.
   */
  skipsCheckout?: boolean;
}

/** A start step as this pane draws it: the host's own, or a folder session's one `open`. */
type ShownStep = Omit<SessionStartStep, 'id'> & { id: SessionStartStep['id'] | 'open' };

/** Before the first read answers, every step is pending. */
export const PENDING_START: SessionStartStep[] = SESSION_START_STEPS.map((id) => ({
  id,
  state: 'pending',
  durationMs: null,
  download: false,
}));

/**
 * The start steps as `Stepper` rows: a label naming what the step acts on, and
 * a meta line that reads as an action while it runs and as a result once it
 * lands — the time the host measured, the branch, "Connected", "Ready".
 */
export function provisioningSteps(
  steps: readonly SessionStartStep[],
  context: ProvisioningContext,
  t: TFunction,
): Step[] {
  return shownSteps(steps, context).map((step) => {
    const key = `sessions.provisioning.steps.${step.id}` as const;
    const label =
      step.id === 'agent' && context.shell
        ? t('sessions.provisioning.steps.agent.shell')
        : t(`${key}.label`, {
            host: context.host,
            repo: context.repo,
            agent: context.agent,
            path: context.folder ?? '',
          });
    return { id: step.id, label, meta: meta(step, context, t), state: step.state };
  });
}

/**
 * The start in one line: the step the host is on, or the next one while none
 * is running. The agent's lasts past the start, since the host says it is
 * running as soon as it is launched and it takes seconds more to say anything.
 */
export function startLine(
  progress: SessionStartProgress | undefined,
  context: ProvisioningContext,
  t: TFunction,
): string {
  const steps = shownSteps(progress?.steps ?? PENDING_START, context);
  const step =
    steps.find(({ state }) => state === 'running') ?? steps.find(({ state }) => state !== 'done');
  if (!step || (step.id === 'agent' && step.state !== 'failed')) {
    return t('sessions.provisioning.steps.agent.coming', { agent: context.agent });
  }
  return meta(step, context, t) ?? t(`sessions.provisioning.steps.${step.id}.doing`);
}

function shownSteps(
  steps: readonly SessionStartStep[],
  context: ProvisioningContext,
): readonly ShownStep[] {
  if (context.folder) return folderSteps(steps);
  return context.skipsCheckout ? cloudSteps(steps) : steps;
}

/**
 * A cloud session whose host skips git checkout (Codex, Antigravity): only the
 * host and the agent run. If the log failed between `host` and `agent` before
 * the agent step started, `deriveSessionStartProgress` marks the first
 * unfinished step (`clone`) failed, so that failure is carried onto `agent`.
 */
function cloudSteps(steps: readonly SessionStartStep[]): ShownStep[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const host = byId.get('host');
  const agent = byId.get('agent');
  const skippedFailed =
    byId.get('clone')?.state === 'failed' || byId.get('worktree')?.state === 'failed';
  const resolvedAgent =
    agent && skippedFailed && agent.state === 'pending'
      ? { ...agent, state: 'failed' as const }
      : agent;
  return [host, resolvedAgent].filter((step) => step !== undefined);
}

/**
 * A folder session's start: the host, then the folder — the one step that
 * stands for what a worktree session spends on the clone and the branch,
 * which a runner reports for a folder only if it reports them at all — then
 * the agent.
 */
function folderSteps(steps: readonly SessionStartStep[]): ShownStep[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const host = byId.get('host');
  const agent = byId.get('agent');
  const opening = [byId.get('clone'), byId.get('worktree')].filter((step) => step !== undefined);
  const open: ShownStep = {
    id: 'open',
    state: openingState(host, opening, agent),
    durationMs: null,
    download: false,
  };
  return [host, open, agent].filter((step) => step !== undefined);
}

/**
 * Opening the folder is done once the agent has started, under way once the
 * host has the session, and failed when either of its steps did.
 */
function openingState(
  host: SessionStartStep | undefined,
  opening: readonly SessionStartStep[],
  agent: SessionStartStep | undefined,
): SessionStartStep['state'] {
  if (opening.some((step) => step.state === 'failed')) return 'failed';
  if (agent && agent.state !== 'pending') return 'done';
  if (host?.state === 'done' || opening.some((step) => step.state === 'running')) return 'running';
  return 'pending';
}

function meta(step: ShownStep, context: ProvisioningContext, t: TFunction) {
  const key = `sessions.provisioning.steps.${step.id}` as const;
  switch (step.state) {
    case 'failed':
      return context.failure ?? t('sessions.provisioning.failed');
    case 'running':
      // A first download is not the quick fetch every later session makes.
      if (step.download) return t('sessions.provisioning.steps.clone.downloading');
      if (step.id === 'agent' && context.cloud) {
        return t('sessions.provisioning.steps.agent.doingCloud');
      }
      return t(`${key}.doing`);
    case 'pending':
      // The one thing worth saying about a step nobody has reported: the
      // machine it waits on is away.
      return step.id === 'host' && context.hostOffline
        ? t('sessions.provisioning.steps.host.offline', { host: context.host })
        : undefined;
    case 'done':
      if (step.id === 'host') return t('sessions.provisioning.steps.host.done');
      if (step.id === 'agent') return t('sessions.provisioning.steps.agent.done');
      if (step.id === 'open') return t('sessions.provisioning.steps.open.done');
      if (step.id === 'worktree') return context.branch;
      return step.durationMs === null
        ? undefined
        : t('sessions.provisioning.took', { seconds: (step.durationMs / 1000).toFixed(1) });
  }
}
