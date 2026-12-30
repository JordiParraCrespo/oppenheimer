import {
  type CodingAgentId,
  effortLevelFor,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import type { CloudAgentProviderId } from '@oppenheimer/shared/schemas/cloud-agent';
import type { SessionPlace } from '@oppenheimer/shared/schemas/session';
import { parseRepositoryKey } from '../../installations/repository-key';
import type {
  CreateSessionCheckout,
  CreateSessionInput,
  StartCloudSessionInput,
} from '../session.entity';
import {
  type EffortPicks,
  engineForPlace,
  type PickedRepository,
  pickedEnvironment,
  type SessionDraft,
  takesPermission,
} from './session-draft';

/**
 * The draft's model, permission and effort as `POST /sessions` takes them: only the controls this agent and
 * model have. A level the draft still holds from the last agent is dropped
 * rather than sent, so a blank terminal records no permission at all, and an
 * effort nobody picked is left to the CLI.
 */
export function toLaunchInput(draft: {
  where?: SessionPlace;
  cloudProvider?: CloudAgentProviderId | null;
  agent: CodingAgentId;
  model: string | null;
  permission: SessionPermission;
  efforts: EffortPicks;
}): CreateSessionInput['launch'] {
  const effort = effortLevelFor(draft.agent, draft.model, draft.efforts[draft.agent]);
  return {
    model: draft.model,
    ...(takesPermission(draft) ? { permission: draft.permission } : {}),
    ...(effort ? { effort } : {}),
  };
}

/**
 * A row whose id no longer parses is dropped rather than sent: it would name a
 * repository this workspace cannot reach, and the API would refuse it with a
 * 404 that says nothing useful to whoever is looking at the screen.
 */
export function toCheckouts(scope: readonly PickedRepository[]): CreateSessionCheckout[] {
  return scope.flatMap((selected) => {
    const ref = parseRepositoryKey(selected.id);
    return ref ? [{ ...ref, baseBranch: selected.branch }] : [];
  });
}

/**
 * Whether the draft names somewhere to run, as the create would carry it: a
 * repository `toCheckouts` keeps for a new worktree or Claude Code's cloud
 * (the cloud takes the first), a folder for a folder session.
 */
export function hasPlace(draft: Pick<SessionDraft, 'where' | 'scope' | 'folder'>): boolean {
  return draft.where === 'folder' ? draft.folder !== null : toCheckouts(draft.scope).length > 0;
}

/**
 * The draft as `POST /sessions/cloud` takes it, or null while it cannot be
 * sent: no vendor picked, no repository, or no task — a vendor's agent runs
 * on one. The project is the caller's to have checked, as for a host session.
 */
export function toStartCloudInput(
  draft: Pick<SessionDraft, 'cloudProvider' | 'cloudModel' | 'projectId' | 'scope'>,
  prompt: string,
  /** The person's name for the session, trimmed; empty sends none. */
  name = '',
): StartCloudSessionInput | null {
  if (!draft.cloudProvider || !prompt.trim()) return null;
  const [checkout] = toCheckouts(draft.scope);
  if (!checkout) return null;
  return {
    provider: draft.cloudProvider,
    checkout,
    prompt,
    ...(draft.projectId ? { projectId: draft.projectId } : {}),
    ...(name.trim() ? { name: name.trim() } : {}),
    ...(draft.cloudModel ? { model: draft.cloudModel } : {}),
  };
}

/**
 * The draft as `POST /sessions` takes it, or null while it cannot be sent: no
 * host, no place, or a vendor's cloud picked. A folder session carries its folder and no checkouts; a
 * worktree session a checkout per picked repository and no folder — never
 * both. The project
 * is the caller's to have checked against the workspace's list: an id it
 * leaves out lands the session in Unassigned.
 */
export function toCreateInput(
  draft: Pick<
    SessionDraft,
    | 'where'
    | 'cloudProvider'
    | 'hostId'
    | 'projectId'
    | 'scope'
    | 'folder'
    | 'agent'
    | 'model'
    | 'permission'
    | 'efforts'
    | 'codexEnvironment'
  >,
  extras: { prompt: string; attachmentIds: readonly string[]; name?: string },
): CreateSessionInput | null {
  // A vendor's cloud is launched by `POST /sessions/cloud`, with no host.
  if (!draft.hostId || draft.cloudProvider) return null;
  const common = {
    hostId: draft.hostId,
    agent: draft.agent,
    ...(draft.projectId ? { projectId: draft.projectId } : {}),
    ...(extras.name?.trim() ? { name: extras.name.trim() } : {}),
    launch: toLaunchInput(draft),
    ...(extras.prompt ? { prompt: extras.prompt } : {}),
    // An upload is named by its bytes, so one picture attached twice is one id
    // twice, and the API refuses a create that names a file twice.
    ...(extras.attachmentIds.length > 0
      ? { attachmentIds: [...new Set(extras.attachmentIds)] }
      : {}),
  };
  if (draft.where === 'folder') return draft.folder ? { ...common, folder: draft.folder } : null;
  const [first, ...rest] = toCheckouts(draft.scope);
  if (!first) return null;
  // A host's cloud takes a task, one repository and its files: the API keeps
  // the files and the task links them, since the cloud never sees the host. It
  // runs Claude Code or Codex, whichever the draft holds (`engineForPlace`).
  if (draft.where === 'cloud') {
    if (!extras.prompt) return null;
    const { agent } = engineForPlace(draft, draft);
    const environment = codexEnvironmentFor({ ...draft, agent });
    return {
      ...common,
      agent,
      launch: toLaunchInput({ ...draft, agent }),
      checkouts: [first],
      cloud: true,
      ...(environment ? { codexEnvironment: environment } : {}),
    };
  }
  return { ...common, checkouts: [first, ...rest] };
}

/**
 * The Codex environment a Codex cloud session is sent with: the one picked on
 * its host, or none — Codex's default environment, with the repository. A
 * pick made on another host is another ChatGPT account's.
 */
function codexEnvironmentFor(
  draft: Pick<SessionDraft, 'where' | 'agent' | 'hostId' | 'codexEnvironment'>,
): string | null {
  if (draft.where !== 'cloud' || draft.agent !== 'codex') return null;
  return pickedEnvironment(draft.codexEnvironment, draft.hostId)?.id ?? null;
}
