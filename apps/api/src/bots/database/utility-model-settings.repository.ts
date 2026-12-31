import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId, UtilityModelSettings } from '@oppenheimer/shared';
import { Repository } from 'typeorm';
import { UtilityModelSettingsMapper } from './utility-model-settings.mapper';
import { UtilityModelSettingsOrmEntity } from './utility-model-settings.orm-entity';
import type { UtilityModelSettingsRepositoryPort } from './utility-model-settings.repository.port';

@Injectable()
export class UtilityModelSettingsRepository implements UtilityModelSettingsRepositoryPort {
  constructor(
    @InjectRepository(UtilityModelSettingsOrmEntity)
    private readonly repository: Repository<UtilityModelSettingsOrmEntity>,
  ) {}

  async find(organizationId: OrganizationId): Promise<UtilityModelSettings> {
    return UtilityModelSettingsMapper.toSettings(
      await this.repository.findOneBy({ organizationId }),
    );
  }

  async put(organizationId: OrganizationId, settings: UtilityModelSettings): Promise<void> {
    await this.repository.upsert({ organizationId, ...settings }, ['organizationId']);
  }
}
