import { BotFollowUpMapper } from '../bot-follow-up.mapper';
import type { BotFollowUpOrmEntity } from '../database/bot-follow-up.orm-entity';
import type { BotFollowUpRepositoryPort } from '../database/bot-follow-up.repository.port';
import type { BotFollowUpEntity } from '../domain/bot-follow-up.entity';
import type { FollowUpJob } from '../domain/bot-follow-up.policy';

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
    if (existing) return { kind: 'existing', followUp: existing };
    followUp.scheduled(job.at);
    this.rows.set(followUp.id, this.mapper.toPersistence(followUp));
    this.jobs.push(job);
    return { kind: 'started' };
  }

  async findOne(organizationId: string, id: string): Promise<BotFollowUpEntity | null> {
    const row = this.rows.get(id);
    return row && row.organizationId === organizationId ? this.load(row) : null;
  }

  async findActive(
    organizationId: string,
    botId: string,
    conditionKey: string,
  ): Promise<BotFollowUpEntity | null> {
    const row = [...this.rows.values()].find(
      (candidate) =>
        candidate.organizationId === organizationId &&
        candidate.botId === botId &&
        candidate.conditionKey === conditionKey &&
        candidate.status === 'active',
    );
    return row ? this.load(row) : null;
  }

  async findForBot(
    organizationId: string,
    botId: string,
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
