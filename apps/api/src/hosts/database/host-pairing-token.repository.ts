import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import type { UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, IsNull, Repository } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { HostPairingTokenEntity } from '../domain/pairing/host-pairing-token.entity';
import { HostResource } from '../hosts.resource';
import { HostPairingTokenMapper } from './host-pairing-token.mapper';
import { HostPairingTokenOrmEntity } from './host-pairing-token.orm-entity';
import type {
  HostPairingTokenRepositoryPort,
  MintFence,
} from './host-pairing-token.repository.port';

const TOKENS_ORDER = byInstant('token', 'DESC');

/** Rolls the mint back, the replaced token's revoke with it. */
class CapReached extends Error {}

/**
 * The routes that mint and revoke a token are `create Host` and `delete Host`.
 * A second resource would be a column map masquerading as a noun, and the day a
 * host is shared by `access_grant` the two listings would diverge with nothing
 * in the policy table to explain it.
 */
@Injectable()
export class HostPairingTokenRepository
  extends ScopedRepositoryBase<HostPairingTokenOrmEntity>
  implements HostPairingTokenRepositoryPort
{
  protected readonly resource = HostResource;
  protected readonly alias = 'token';

  constructor(
    @InjectRepository(HostPairingTokenOrmEntity)
    protected readonly repository: Repository<HostPairingTokenOrmEntity>,
    private readonly mapper: HostPairingTokenMapper,
  ) {
    super();
  }

  async revoke(entity: HostPairingTokenEntity): Promise<void> {
    await this.revokeWithin(this.repository.manager, entity);
  }

  async findAll(scope: AccessScope): Promise<HostPairingTokenEntity[]> {
    const records = await this.scopedQuery(scope).orderBy('token.createdAt', 'DESC').getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  findPage(scope: AccessScope, page: ListPageRequest): Promise<ListPage<HostPairingTokenEntity>> {
    return readListPage(this.scopedQuery(scope), TOKENS_ORDER, page, (record) =>
      this.mapper.toDomain(record),
    );
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<HostPairingTokenEntity>> {
    const record = await this.scopedQuery(scope).andWhere('token.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async revokeUnspentIssuedUnverified(
    ownerUserId: UserId,
    mintedUpTo: Date,
    now: Date,
  ): Promise<number> {
    const [, affected] = (await this.repository.query(
      `UPDATE "host_pairing_token"
          SET "revokedAt" = $3, "updatedAt" = $3
        WHERE "ownerUserId" = $1
          AND "issuedVerified" = false
          AND "redeemedAt" IS NULL
          AND "revokedAt" IS NULL
          AND "createdAt" <= $2`,
      [ownerUserId, mintedUpTo, now],
    )) as [unknown[], number];
    return affected;
  }

  async insertWithinCap(entity: HostPairingTokenEntity, fence: MintFence): Promise<boolean> {
    try {
      await this.repository.manager.transaction(async (manager) => {
        // Held to the end of the transaction: the owner's next mint waits here,
        // so it counts after this one's insert rather than beside it.
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          `host_pairing_token:${entity.ownerUserId}`,
        ]);
        const tokens = manager.getRepository(HostPairingTokenOrmEntity);
        if (fence.replacing) await this.revokeWithin(manager, fence.replacing);
        const spendable = await tokens
          .createQueryBuilder('token')
          .where('token.ownerUserId = :ownerUserId', { ownerUserId: entity.ownerUserId })
          .andWhere('token.redeemedAt IS NULL')
          .andWhere('token.revokedAt IS NULL')
          .andWhere('token.expiresAt > :now', { now: fence.now })
          .getCount();
        if (spendable >= fence.cap) throw new CapReached();
        await tokens.insert(this.mapper.toPersistence(entity));
      });
      return true;
    } catch (error) {
      if (error instanceof CapReached) return false;
      throw error;
    }
  }

  async findOneByHash(tokenHash: string): Promise<Option<HostPairingTokenEntity>> {
    const record = await this.unscopedQuery(
      'the presented secret is the credential; a machine redeeming a token has no access scope',
    )
      .where('token.tokenHash = :tokenHash', { tokenHash })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  private async revokeWithin(
    manager: EntityManager,
    { id, revokedAt, updatedAt }: HostPairingTokenEntity,
  ): Promise<void> {
    await manager
      .getRepository(HostPairingTokenOrmEntity)
      .update({ id, revokedAt: IsNull() }, { revokedAt, updatedAt });
  }
}
