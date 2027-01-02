import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import { isOrganizationAllowed, type ResourceScope } from '@oppenheimer/shared';
import type { SessionLoaderPort } from '../../../application/session-loader.port';
import type { WorkSessionEntity } from '../../../domain/work-session.entity';
import { SESSION_LOADER } from '../../../sessions.di-tokens';
import type { SessionShareRepositoryPort } from '../database/session-share.repository.port';
import type { SessionShareEntity, SessionShareViewer } from '../domain/session-share.entity';
import { SESSION_SHARE_REPOSITORY } from '../sharing.di-tokens';
import {
  SessionShareNotFoundError,
  SessionShareNotInvitedError,
  SessionShareSignInRequiredError,
} from './sharing-errors.factory';

export interface OpenedShare {
  share: SessionShareEntity;
  session: WorkSessionEntity;
  viewer: SessionShareViewer;
}

/**
 * What a share's address opens, for this viewer, or the refusal.
 *
 * Opening a share always needs an account, so nobody signed in is told to
 * sign in before anything is read: a signed-out caller learns nothing about
 * the address, not even whether it was ever shared. The lookup is unscoped, by
 * the address, then the session it names, read the way the relay reads one; the
 * share's own judgment of the viewer is the authorization, inside what the
 * credential they came with is pinned to (`reach`). A share of an organization
 * outside that pin, a closed session, or a share pointing outside its own
 * workspace's session, is the same `SHARE_NOT_FOUND` as an unknown address.
 * What the person who shared it may still do is not asked here: the relay
 * asks it, at redemption and on its timer, which is where it can change
 * under an open terminal.
 */
@Injectable()
export class SessionShareAccessResolver {
  constructor(
    @Inject(SESSION_SHARE_REPOSITORY)
    private readonly shares: SessionShareRepositoryPort,
    @Inject(SESSION_LOADER)
    private readonly sessions: SessionLoaderPort,
    private readonly clock: Clock,
  ) {}

  async open(
    slug: string,
    viewer: SessionShareViewer | null,
    reach: ResourceScope | undefined,
  ): Promise<OpenedShare> {
    if (!viewer) throw new SessionShareSignInRequiredError();
    const found = await this.shares.findOneBySlug(slug);
    if (found.isNone()) throw new SessionShareNotFoundError();
    const share = found.unwrap();
    if (reach && !isOrganizationAllowed(reach, share.organizationId)) {
      throw new SessionShareNotFoundError();
    }
    switch (share.refusalFor(viewer, this.clock.now().toDate())) {
      case 'gone':
        throw new SessionShareNotFoundError();
      case 'not_invited':
        throw new SessionShareNotInvitedError();
    }
    const session = await this.sessions.findForMachine(share.sessionId);
    if (!session || session.organizationId !== share.organizationId || session.isResolved) {
      throw new SessionShareNotFoundError();
    }
    return { share, session, viewer };
  }
}
