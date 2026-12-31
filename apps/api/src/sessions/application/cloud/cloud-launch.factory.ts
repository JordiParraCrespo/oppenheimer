import type { OrganizationId, SessionId, StartCloudSessionDto } from '@oppenheimer/shared';
import type { CloudAgentLaunch } from '../../../cloud-agents/application/cloud-runs.port';
import {
  type CloudRunReport,
  SessionCloudRunEntity,
} from '../../domain/cloud/session-cloud-run.entity';

/** What a cloud session asks its vendor to start, under the session's own id. */
export function cloudLaunchOf(
  sessionId: SessionId,
  input: StartCloudSessionDto,
  source: { repositoryUrl: string; startingRef: string },
): CloudAgentLaunch {
  return {
    id: sessionId,
    prompt: input.prompt,
    repositoryUrl: source.repositoryUrl,
    startingRef: source.startingRef,
    model: input.model ?? null,
  };
}

/** The run the vendor started, as the session's vendor half keeps it. */
export function launchedRunOf(
  session: { id: SessionId; organizationId: OrganizationId },
  input: StartCloudSessionDto,
  launched: { externalId: string; url: string | null; run: CloudRunReport },
  repositoryUrl: string,
  now: Date,
): SessionCloudRunEntity {
  return SessionCloudRunEntity.launched(
    {
      organizationId: session.organizationId,
      sessionId: session.id,
      provider: input.provider,
      externalId: launched.externalId,
      url: launched.url,
      repositoryUrl,
      run: launched.run,
    },
    now,
  );
}
