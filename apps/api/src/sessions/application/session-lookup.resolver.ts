import { Inject, Injectable } from '@nestjs/common';
import type { SessionId } from '@oppenheimer/shared';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import { WORK_SESSION_REPOSITORY } from '../sessions.di-tokens';
import type {
  SessionAttachTarget,
  SessionCredentialTarget,
  SessionLookupPort,
} from './session-lookup.port';

@Injectable()
export class SessionLookupResolver implements SessionLookupPort {
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
  ) {}

  async findAttachTarget(sessionId: SessionId): Promise<SessionAttachTarget | null> {
    // Asked again every minute for each open terminal, so not the whole aggregate.
    const found = await this.sessions.findAttachTargetForMachine(sessionId);
    if (found.isNone()) return null;
    const session = found.unwrap();
    // A cloud session has no terminal of ours to attach to.
    if (session.hostId === null) return null;
    return {
      id: session.id,
      organizationId: session.organizationId,
      hostId: session.hostId,
      state: attachStateOf(session),
    };
  }

  async findCredentialTarget(
    sessionId: SessionId,
    checkoutId: string,
  ): Promise<SessionCredentialTarget | null> {
    const found = await this.sessions.findOneByIdForMachine(sessionId);
    if (found.isNone()) return null;
    const session = found.unwrap();
    const checkout = session.checkouts.find((candidate) => candidate.id === checkoutId);
    if (!checkout || session.hostId === null) return null;
    return {
      hostId: session.hostId,
      installationId: checkout.installationId,
      githubRepoId: Number(checkout.githubRepoId),
      live: !session.isResolved && !checkout.isRemoved,
      createdByUserId: session.createdByUserId,
    };
  }
}

function attachStateOf(session: {
  state: string;
  stoppedAt: Date | null;
}): SessionAttachTarget['state'] {
  if (session.state === 'resolved') return 'resolved';
  return session.stoppedAt !== null ? 'stopped' : 'live';
}
