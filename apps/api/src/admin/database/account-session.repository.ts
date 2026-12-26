import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Session } from '../../auth/database/session.orm-entity';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type {
  AccountSession,
  AccountSessionRepositoryPort,
} from './account-session.repository.port';

const SIGNED_IN_ORDER = byInstant('session', 'DESC');

@Injectable()
export class AccountSessionRepository implements AccountSessionRepositoryPort {
  constructor(
    @InjectRepository(Session)
    private readonly sessions: Repository<Session>,
  ) {}

  findLivePage(userId: string, page: ListPageRequest): Promise<ListPage<AccountSession>> {
    // IDX_session_userId.
    const query = this.sessions
      .createQueryBuilder('session')
      .where('session.userId = :userId', { userId })
      .andWhere('session.expiresAt > :now', { now: new Date() });
    return readListPage(query, SIGNED_IN_ORDER, page, (record) => ({
      id: record.id,
      userId: record.userId,
      expiresAt: record.expiresAt,
      ipAddress: record.ipAddress,
      userAgent: record.userAgent,
      createdAt: record.createdAt,
    }));
  }
}
