import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import type { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import { SessionCheckoutMapper } from './session-checkout.mapper';
import { SessionCheckoutOrmEntity } from './session-checkout.orm-entity';

/**
 * The `session_checkout` table, for `WorkSessionRepository` alone. A checkout is
 * a member of the session aggregate, so nothing outside the session's own
 * adapter reaches it: every write here runs inside a transaction that adapter
 * opened, and every read is part of loading a session.
 */
export class SessionCheckoutRepository {
  constructor(private readonly manager: EntityManager) {}

  async insert(manager: EntityManager, checkouts: readonly SessionCheckoutEntity[]): Promise<void> {
    if (checkouts.length === 0) return;
    await manager
      .getRepository(SessionCheckoutOrmEntity)
      .insert(checkouts.map((checkout) => SessionCheckoutMapper.toPersistence(checkout)));
  }

  async retire(manager: EntityManager, checkout: SessionCheckoutEntity, now: Date): Promise<void> {
    await manager
      .getRepository(SessionCheckoutOrmEntity)
      .update({ id: checkout.id }, { removedAt: checkout.removedAt ?? now });
  }

  /** One session's checkouts, oldest first, on the caller's transaction. */
  findForSession(
    manager: EntityManager,
    sessionId: SessionId,
  ): Promise<SessionCheckoutOrmEntity[]> {
    return manager.getRepository(SessionCheckoutOrmEntity).find({
      where: { sessionId },
      order: { createdAt: 'ASC' },
    });
  }

  /** Checkouts for a page of sessions, in one query rather than one per row. */
  async findForSessions(sessionIds: SessionId[]): Promise<Map<string, SessionCheckoutOrmEntity[]>> {
    const byId = new Map<string, SessionCheckoutOrmEntity[]>();
    if (sessionIds.length === 0) return byId;
    const records = await this.manager
      .getRepository(SessionCheckoutOrmEntity)
      .createQueryBuilder('checkout')
      .where('checkout.sessionId IN (:...sessionIds)', { sessionIds })
      .orderBy('checkout.createdAt', 'ASC')
      .getMany();
    for (const record of records) {
      const existing = byId.get(record.sessionId);
      if (existing) existing.push(record);
      else byId.set(record.sessionId, [record]);
    }
    return byId;
  }

  async deleteForOrganization(
    manager: EntityManager,
    organizationId: OrganizationId,
  ): Promise<void> {
    await manager.delete(SessionCheckoutOrmEntity, { organizationId });
  }
}
