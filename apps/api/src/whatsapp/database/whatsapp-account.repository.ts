import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService, uniqueViolationOf } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import { WHATSAPP_OWNER_CODE_ATTEMPTS } from '../domain/whatsapp-owner-code.policy';
import { WhatsappResource } from '../whatsapp.resource';
import { WhatsappAccountMapper } from './whatsapp-account.mapper';
import { WhatsappAccountOrmEntity } from './whatsapp-account.orm-entity';
import type { WhatsappAccountRepositoryPort } from './whatsapp-account.repository.port';

@Injectable()
export class WhatsappAccountRepository
  extends ScopedRepositoryBase<WhatsappAccountOrmEntity>
  implements WhatsappAccountRepositoryPort
{
  protected readonly resource = WhatsappResource;
  protected readonly alias = 'account';

  constructor(
    @InjectRepository(WhatsappAccountOrmEntity)
    protected readonly repository: Repository<WhatsappAccountOrmEntity>,
    private readonly mapper: WhatsappAccountMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findAllOwn(scope: AccessScope): Promise<WhatsappAccountEntity[]> {
    const records = await this.ownQuery(scope)
      .orderBy('account.createdAt', 'ASC')
      .addOrderBy('account.id', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOwnById(scope: AccessScope, id: string): Promise<Option<WhatsappAccountEntity>> {
    const record = await this.ownQuery(scope).andWhere('account.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findByHostForSystem(hostId: HostId): Promise<Option<WhatsappAccountEntity>> {
    const record = await this.repository.findOneBy({ hostId });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findByIdForSystem(
    organizationId: OrganizationId,
    id: string,
  ): Promise<Option<WhatsappAccountEntity>> {
    const record = await this.repository.findOneBy({ organizationId, id });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(account: WhatsappAccountEntity, limit: number): Promise<CappedInsertOutcome> {
    const { organizationId, userId, hostId } = account;
    try {
      return await this.outbox.transaction(async (manager) => {
        // One new number per person at a time: a second waits here, then counts the first.
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          `whatsapp_account:${organizationId}:${userId}`,
        ]);
        const repository = manager.getRepository(WhatsappAccountOrmEntity);
        // Before the count: a host the person has just filled is no refusal for being full.
        // allow(unscoped-read): a host holds one number, whoever's; the answer says that it is taken, not by whom.
        if (await repository.existsBy({ hostId })) return 'taken';
        const held = await repository.countBy({ organizationId, userId });
        if (held >= limit) return 'limit_reached';
        await repository.insert(this.mapper.toPersistence(account));
        return 'inserted';
      });
    } catch (error) {
      // Someone else's, who holds another lock, landed on the host first.
      if (uniqueViolationOf(error) === 'UQ_whatsapp_account_host') return 'taken';
      throw error;
    }
  }

  async save(account: WhatsappAccountEntity): Promise<void> {
    const {
      id,
      organizationId,
      userId,
      hostId: _hostId,
      label: _label,
      answeringBotId: _answeringBotId,
      ownerPhone: _ownerPhone,
      ownerPendingPhone: _ownerPendingPhone,
      ownerCodeHash: _ownerCodeHash,
      ownerCodeExpiresAt: _ownerCodeExpiresAt,
      ownerCodeAttempts: _ownerCodeAttempts,
      ownerConfirmedAt: _ownerConfirmedAt,
      ownerMovedAt: _ownerMovedAt,
      ownerMovedToldAt: _ownerMovedToldAt,
      ...changes
    } = this.mapper.toPersistence(account);
    await this.outbox.writeWithEvents([account], async (manager) => {
      await manager.getRepository(WhatsappAccountOrmEntity).update(
        { id, organizationId, userId },
        account.ownerForgotten
          ? {
              ...changes,
              ownerPhone: null,
              ownerPendingPhone: null,
              ownerCodeHash: null,
              ownerCodeExpiresAt: null,
              ownerCodeAttempts: 0,
              ownerConfirmedAt: null,
              ownerMovedAt: null,
              ownerMovedToldAt: null,
            }
          : changes,
      );
    });
  }

  async saveRepair(account: WhatsappAccountEntity): Promise<void> {
    await this.repository.update(
      { id: account.id, organizationId: account.organizationId, userId: account.userId },
      {
        label: account.label,
        status: account.status,
        qr: account.qr,
        qrExpiresAt: account.qrExpiresAt,
        statusReason: account.statusReason,
      },
    );
  }

  async saveAnswering(account: WhatsappAccountEntity): Promise<void> {
    await this.repository.update(
      { id: account.id, organizationId: account.organizationId, userId: account.userId },
      { answeringBotId: account.answeringBotId },
    );
  }

  async saveOwnerCode(account: WhatsappAccountEntity, whileCodeHash?: string): Promise<void> {
    await this.repository.update(
      {
        id: account.id,
        organizationId: account.organizationId,
        userId: account.userId,
        ...(whileCodeHash === undefined ? {} : { ownerCodeHash: whileCodeHash }),
      },
      {
        ownerPendingPhone: account.ownerPendingPhone,
        ownerCodeHash: account.ownerCodeHash,
        ownerCodeExpiresAt: account.ownerCodeExpiresAt,
        ownerCodeAttempts: account.ownerCodeAttempts,
      },
    );
  }

  async saveOwner(account: WhatsappAccountEntity, usedCodeHash: string): Promise<boolean> {
    // PK_whatsapp_account, conditional on the code it was checked against
    // and on its tries not being spent; a wrong try is counted in the row.
    const where = `id = $1 AND "organizationId" = $2 AND "ownerCodeHash" = $3 AND "ownerCodeAttempts" < $4`;
    const params = [account.id, account.organizationId, usedCodeHash, WHATSAPP_OWNER_CODE_ATTEMPTS];
    const [, affected]: [unknown, number] =
      account.ownerCodeHash === null
        ? await this.repository.query(
            `UPDATE whatsapp_account
                SET "ownerPhone" = $5, "ownerPendingPhone" = NULL, "ownerCodeHash" = NULL,
                    "ownerCodeExpiresAt" = NULL, "ownerCodeAttempts" = 0,
                    "ownerConfirmedAt" = now(), "ownerMovedAt" = NULL, "ownerMovedToldAt" = NULL,
                    "updatedAt" = now()
              WHERE ${where}`,
            [...params, account.ownerPhone],
          )
        : await this.repository.query(
            `UPDATE whatsapp_account SET "ownerCodeAttempts" = "ownerCodeAttempts" + 1 WHERE ${where}`,
            params,
          );
    return affected === 1;
  }

  async saveOwnerMoved(account: WhatsappAccountEntity): Promise<boolean> {
    // PK_whatsapp_account, conditional on what `ownerMoved` judged the move against.
    const { id, organizationId, ownerPhone, ownerMovedAt } = account;
    const result = await this.repository
      .createQueryBuilder()
      .update()
      .set({ ownerMovedAt })
      .where('"id" = :id AND "organizationId" = :organizationId', { id, organizationId })
      .andWhere('"ownerPhone" = :ownerPhone', { ownerPhone })
      .andWhere('("ownerConfirmedAt" IS NULL OR "ownerConfirmedAt" < :ownerMovedAt)')
      .andWhere('("ownerMovedAt" IS NULL OR "ownerMovedAt" < :ownerMovedAt)', { ownerMovedAt })
      .execute();
    return result.affected === 1;
  }

  async saveOwnerTold(account: WhatsappAccountEntity): Promise<boolean> {
    // PK_whatsapp_account, conditional on the move it tells of.
    const { id, organizationId, ownerMovedAt, ownerMovedToldAt } = account;
    const result = await this.repository
      .createQueryBuilder()
      .update()
      .set({ ownerMovedToldAt })
      .where('"id" = :id AND "organizationId" = :organizationId', { id, organizationId })
      .andWhere('"ownerMovedAt" = :ownerMovedAt', { ownerMovedAt })
      .execute();
    return result.affected === 1;
  }

  async saveOwnerTrusted(account: WhatsappAccountEntity): Promise<void> {
    await this.repository.update(
      { id: account.id, organizationId: account.organizationId, userId: account.userId },
      {
        ownerConfirmedAt: account.ownerConfirmedAt,
        ownerMovedAt: account.ownerMovedAt,
        ownerMovedToldAt: account.ownerMovedToldAt,
      },
    );
  }

  async delete(account: WhatsappAccountEntity): Promise<void> {
    await this.repository.delete({
      id: account.id,
      organizationId: account.organizationId,
      userId: account.userId,
    });
  }

  /**
   * The workspace clause is the scope's; the owner is this repository's, so
   * even a caller who can read every row of the workspace reads only their own.
   */
  private ownQuery(scope: AccessScope) {
    return this.scopedQuery(scope).andWhere('account.userId = :userId', {
      userId: scope.userId,
    });
  }
}
