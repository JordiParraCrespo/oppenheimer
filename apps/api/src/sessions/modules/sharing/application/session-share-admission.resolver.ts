import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import type { SessionId, UserId } from '@oppenheimer/shared';
import type { SessionShareRepositoryPort } from '../database/session-share.repository.port';
import type { SessionShareViewer } from '../domain/session-share.entity';
import { SESSION_SHARE_REPOSITORY } from '../sharing.di-tokens';
import type { SessionShareAdmissionPort } from './session-share-admission.port';

@Injectable()
export class SessionShareAdmissionResolver implements SessionShareAdmissionPort {
  constructor(
    @Inject(SESSION_SHARE_REPOSITORY)
    private readonly shares: SessionShareRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async shareAdmits(
    shareId: string,
    sessionId: SessionId,
    sharedByUserId: UserId,
    viewer: SessionShareViewer,
    readOnly: boolean,
  ): Promise<boolean> {
    const found = await this.shares.findOneById(shareId);
    if (found.isNone()) return false;
    const share = found.unwrap();
    if (share.sessionId !== sessionId || share.sharedByUserId !== sharedByUserId) return false;
    if (share.refusalFor(viewer, this.clock.now().toDate()) !== null) return false;
    return readOnly || !share.readOnly;
  }
}
