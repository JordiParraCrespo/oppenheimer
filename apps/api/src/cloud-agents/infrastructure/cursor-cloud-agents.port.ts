import type {
  CloudAgentRepositoryListing,
  CloudAgentRunState,
} from '../application/cloud-agent-provider.port';

/** How long an account's repositories are cached: Cursor allows one listing a minute and thirty an hour per person. */
export const CURSOR_REPOSITORIES_TTL_MINUTES = 10;

/** A Cursor key, and what its calls count against (`CursorCloudAgentsGateway`). */
export interface CursorAccess {
  apiKey: string;
  /** `user:<cursor user id>`, or a digest of the key for one that names no person. */
  bucket: string;
}

/** Who a key is, as `GET /v1/me` says. */
export interface CursorKeyOwner {
  keyName: string;
  // allow(raw-id): Cursor’s account, not one of ours.
  userId: string | null;
  email: string | null;
}

/** What a launch asks Cursor for. */
export interface CursorLaunch {
  /** Our id, sent as Cursor's agent id (`bc-<id>`) so a retried launch cannot start a second agent. */
  agentId: string;
  prompt: string;
  repositoryUrl: string;
  startingRef: string | null;
  model: string | null;
}

/** An agent and its latest run, in our words. */
export interface CursorAgentRun extends CloudAgentRunState {
  agentId: string;
  name: string;
  url: string | null;
}

/** A model Cursor offers; its own default ("Auto") is not listed: a launch names no model for it. */
export interface CursorModel {
  id: string;
  label: string;
}

/**
 * Cursor's Cloud Agents API (v1). Every call may throw `CLOUD_AGENTS_007` for
 * a rate limit, `CLOUD_AGENTS_005` for a key Cursor refuses, `CLOUD_AGENTS_010`
 * for a request it refuses as asked, and `CLOUD_AGENTS_006` for anything else.
 */
export interface CursorCloudAgentsPort {
  me(apiKey: string): Promise<CursorKeyOwner>;
  /** Starts the agent, or answers the one an earlier launch under the same id already started. */
  launch(access: CursorAccess, launch: CursorLaunch): Promise<CursorAgentRun>;
  /** The agent a launch under this id started, or null when Cursor has none. Starts nothing. */
  find(access: CursorAccess, launchId: string): Promise<CursorAgentRun | null>;
  read(access: CursorAccess, agentId: string, runId: string): Promise<CloudAgentRunState>;
  /**
   * A next instruction to an agent that is not on a run: a new run
   * (`POST /v1/agents/{id}/runs`). `CLOUD_AGENTS_012` while one runs.
   */
  followUp(access: CursorAccess, agentId: string, prompt: string): Promise<CloudAgentRunState>;
  /** Cached per account for an hour: the list changes with Cursor's releases. */
  models(access: CursorAccess): Promise<CursorModel[]>;
  /** Cached per account for `CURSOR_REPOSITORIES_TTL_MINUTES`: Cursor allows one call a minute. */
  repositories(access: CursorAccess): Promise<CloudAgentRepositoryListing>;
}
