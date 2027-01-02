import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Clock } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { MoreThan, type Repository } from 'typeorm';
import { Session } from '../../auth/database/session.orm-entity';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { OwnedSession, SessionReaderPort } from './session.repository.port';

/**
 * Newest sign-in first. Not the last-seen instant the whole list is ordered by:
 * every request moves that one, and a session moved mid-walk is skipped.
 */
const SIGNED_IN_ORDER = byInstant('session', 'DESC');

/**
 * Expired rows are filtered out: Better Auth leaves them until cleanup, and a
 * device that can no longer authenticate needs no "sign out" button.
 *
 * Delegated rows (`DelegatedSessionAdapter`'s bridges, issue #122) are filtered
 * out by both methods, so the revoke command finds such an id "not found": a
 * credential is revoked where it is managed, not by signing out a bridge it
 * would rebuild on its next request.
 */
@Injectable()
export class SessionRepository implements SessionReaderPort {
  constructor(
    @InjectRepository(Session)
    private readonly repository: Repository<Session>,
    private readonly clock: Clock,
  ) {}

  async findActiveByUserId(userId: UserId): Promise<OwnedSession[]> {
    const records = await this.repository.find({
      where: { userId, delegated: false, expiresAt: MoreThan(this.clock.now().toDate()) },
      order: { updatedAt: 'DESC' },
    });
    return records.map(toOwnedSession);
  }

  findActivePage(userId: UserId, page: ListPageRequest): Promise<ListPage<OwnedSession>> {
    // IDX_session_userId.
    const query = this.repository
      .createQueryBuilder('session')
      .where('session.userId = :userId AND session.delegated = false', { userId })
      .andWhere('session.expiresAt > :now', { now: this.clock.now().toDate() });
    return readListPage(query, SIGNED_IN_ORDER, page, toOwnedSession);
  }

  async findOneById(sessionId: string): Promise<Option<OwnedSession>> {
    const record = await this.repository.findOneBy({ id: sessionId, delegated: false });
    return record ? Some(toOwnedSession(record)) : None;
  }
}

function toOwnedSession(record: Session): OwnedSession {
  return {
    id: record.id,
    userId: record.userId,
    token: record.token,
    ipAddress: record.ipAddress,
    userAgent: record.userAgent,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    expiresAt: record.expiresAt,
  };
}
