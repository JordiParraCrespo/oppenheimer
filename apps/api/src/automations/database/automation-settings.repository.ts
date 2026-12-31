import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId } from '@oppenheimer/shared';
import { In, Repository } from 'typeorm';
import { type WorkspaceLimits, workspaceLimitsOf } from '../domain/automation-limits.policy';
import { AutomationSettingsOrmEntity } from './automation-settings.orm-entity';
import type { AutomationSettingsRepositoryPort } from './automation-settings.repository.port';

@Injectable()
export class AutomationSettingsRepository implements AutomationSettingsRepositoryPort {
  constructor(
    @InjectRepository(AutomationSettingsOrmEntity)
    private readonly repository: Repository<AutomationSettingsOrmEntity>,
  ) {}

  async find(organizationId: OrganizationId): Promise<WorkspaceLimits> {
    return workspaceLimitsOf(await this.repository.findOneBy({ organizationId }));
  }

  async findMany(
    organizationIds: readonly OrganizationId[],
  ): Promise<Map<string, WorkspaceLimits>> {
    if (organizationIds.length === 0) return new Map();
    const records = await this.repository.findBy({ organizationId: In([...organizationIds]) });
    const byWorkspace = new Map(records.map((record) => [record.organizationId, record]));
    return new Map(
      organizationIds.map((id) => [id, workspaceLimitsOf(byWorkspace.get(id) ?? null)]),
    );
  }

  async upsert(organizationId: OrganizationId, limits: WorkspaceLimits): Promise<void> {
    await this.repository.upsert({ organizationId, ...limits }, ['organizationId']);
  }
}
