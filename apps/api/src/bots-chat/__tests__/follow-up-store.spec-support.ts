import type { KeysetCursor } from '@oppenheimer/backend-ddd';
import type { BotFollowUpStatus, BotId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { BotFollowUpMapper } from '../database/bot-follow-up.mapper';
import type { BotFollowUpOrmEntity } from '../database/bot-follow-up.orm-entity';
import type {
  BotFollowUpPage,
  BotFollowUpRepositoryPort,
} from '../database/bot-follow-up.repository.port';
import type { BotFollowUpEntity } from '../domain/follow-ups/bot-follow-up.entity';
import type { FollowUpJob } from '../domain/follow-ups/bot-follow-up.policy';

/**
 * The follow-up table as the repository keeps it, in memory: one active row
 * per bot and condition, a write that wins only at the version it was loaded
 * at, and the jobs each write staged, in order. Rows go through the mapper
 * both ways, so a spec reads what a reload would.
 */
export class FollowUpStore implements BotFollowUpRepositoryPort {
  readonly rows = new Map<string, BotFollowUpOrmEntity>();
  readonly jobs: FollowUpJob[] = [];
  private readonly mapper = new BotFollowUpMapper();

  async start(
    followUp: BotFollowUpEntity,
    job: FollowUpJob,
  ): Promise<{ kind: 'started' } | { kind: 'existing'; followUp: BotFollowUpEntity }> {
    const existing = await this.findActive(
      followUp.organizationId,
      followUp.botId,
      followUp.conditionKey,
    );
    if (existing.isSome()) return { kind: 'existing', followUp: existing.unwrap() };
    followUp.scheduled(job.at);
    this.rows.set(followUp.id, this.mapper.toPersistence(followUp));
    this.jobs.push(job);
    return { kind: 'started' };
  }

  async findOne(organizationId: OrganizationId, id: string): Promise<Option<BotFollowUpEntity>> {
    const row = this.rows.get(id);
    return row && row.organizationId === organizationId ? Some(this.load(row)) : None;
  }

  async findActive(
    organizationId: OrganizationId,
    botId: BotId,
    conditionKey: string,
  ): Promise<Option<BotFollowUpEntity>> {
    const row = [...this.rows.values()].find(
      (candidate) =>
        candidate.organizationId === organizationId &&
        candidate.botId === botId &&
        candidate.conditionKey === conditionKey &&
        candidate.status === 'active',
    );
    return row ? Some(this.load(row)) : None;
  }

  async findForBot(
    organizationId: OrganizationId,
    botId: BotId,
    limit: number,
  ): Promise<BotFollowUpEntity[]> {
    return [...this.rows.values()]
      .filter((row) => row.organizationId === organizationId && row.botId === botId)
      .sort(
        (a, b) =>
          Number(a.status !== 'active') - Number(b.status !== 'active') ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )
      .slice(0, limit)
      .map((row) => this.load(row));
  }

  /** Newest first; the key is the row's ISO time, which is all a store in memory holds. */
  async findPage(
    organizationId: OrganizationId,
    botId: BotId,
    status: BotFollowUpStatus | undefined,
    limit: number,
    after?: KeysetCursor,
  ): Promise<BotFollowUpPage> {
    const keyOf = (row: BotFollowUpOrmEntity) => row.createdAt.toISOString();
    const rows = [...this.rows.values()]
      .filter(
        (row) =>
          row.organizationId === organizationId &&
          row.botId === botId &&
          (!status || row.status === status),
      )
      .sort((a, b) => keyOf(b).localeCompare(keyOf(a)) || b.id.localeCompare(a.id));
    const rest = after
      ? rows.filter(
          (row) => keyOf(row) < after.key || (keyOf(row) === after.key && row.id < after.id),
        )
      : rows;
    const items = rest.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items: items.map((row) => this.load(row)),
      next: rest.length > limit && last ? { key: keyOf(last), id: last.id } : null,
      total: rows.length,
    };
  }

  async write(followUp: BotFollowUpEntity, job: FollowUpJob | null): Promise<boolean> {
    const row = this.rows.get(followUp.id);
    if (!row || row.version !== followUp.version) return false;
    this.rows.set(followUp.id, {
      ...this.mapper.toPersistence(followUp),
      version: row.version + 1,
    });
    if (job) this.jobs.push(job);
    followUp.markVersionWritten();
    return true;
  }

  /** The row as stored now, for a spec to assert on. */
  stored(id: string): BotFollowUpEntity {
    const row = this.rows.get(id);
    if (!row) throw new Error(`No follow-up ${id}`);
    return this.load(row);
  }

  private load(row: BotFollowUpOrmEntity): BotFollowUpEntity {
    return this.mapper.toDomain({ ...row, updatedAt: row.updatedAt ?? row.createdAt });
  }
}
