import type { LlmService } from '@oppenheimer/backend-llm';

/** The model one of a workspace's utility calls runs on. */
export interface UtilityLlm {
  llm: LlmService;
  /**
   * The model the workspace chose, or its provider's default. Undefined on the
   * server's own model, where the caller's default for that call applies
   * (`SESSION_NAMER_MODEL`, `LLM_MODEL`).
   */
  model?: string;
  /**
   * Whether the call may set `temperature` and `maxTokens`: the server's LLM
   * takes them; a workspace's credential runs on a bot engine, which refuses
   * them.
   */
  sampling: boolean;
}

/**
 * What a workspace's short product calls run on (`UTILITY_LLM`): a session's
 * title, a pull request's brief. Null is no model at all, and the caller
 * falls back to what needs none (the prompt's words, the description).
 */
export interface UtilityLlmPort {
  for(organizationId: string, now: Date): Promise<UtilityLlm | null>;
}
