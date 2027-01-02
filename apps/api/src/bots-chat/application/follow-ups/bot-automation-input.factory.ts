import type { HostId, ProjectId, TriggerInputDto } from '@oppenheimer/shared';

/** An `automations_create` call as the bot writes it, its triggers already mapped. */
export interface AutomationCreateCall {
  name: string;
  prompt: string;
  project_id: ProjectId;
  agent: string;
  model?: string;
  place: string;
  host_id?: HostId;
  repositories: { installation_id: string; github_repo_id: number }[];
  permission: string;
  overlap?: string;
  active: boolean;
  max_runs_per_hour?: number;
}

/**
 * The call as the create-automation command's input, unchecked: the shared
 * schema decides whether it holds (`createAutomationSchema`). A host the call
 * leaves out is null, as the editor sends it for a vendor's cloud. Pure.
 */
export function toCreateAutomationInput(
  call: AutomationCreateCall,
  triggers: readonly TriggerInputDto[],
): Record<string, unknown> {
  return {
    name: call.name,
    prompt: call.prompt,
    projectId: call.project_id,
    agent: call.agent,
    place: call.place,
    hostId: call.host_id ?? null,
    repositories: call.repositories.map((repository) => ({
      installationId: repository.installation_id,
      githubRepoId: repository.github_repo_id,
    })),
    triggers,
    launch: { permission: call.permission, ...(call.model ? { model: call.model } : {}) },
    active: call.active,
    ...(call.overlap ? { overlap: call.overlap } : {}),
    ...(call.max_runs_per_hour ? { maxRunsPerHour: call.max_runs_per_hour } : {}),
  };
}
