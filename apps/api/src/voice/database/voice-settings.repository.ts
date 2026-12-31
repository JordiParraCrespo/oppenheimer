import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId, VoiceSettings, VoiceSettingsChange } from '@oppenheimer/shared';
import { Repository } from 'typeorm';
import { VoiceSettingsMapper } from './voice-settings.mapper';
import { VoiceSettingsOrmEntity } from './voice-settings.orm-entity';
import type { VoiceSettingsRepositoryPort } from './voice-settings.repository.port';

@Injectable()
export class VoiceSettingsRepository implements VoiceSettingsRepositoryPort {
  constructor(
    @InjectRepository(VoiceSettingsOrmEntity)
    private readonly repository: Repository<VoiceSettingsOrmEntity>,
  ) {}

  async find(organizationId: OrganizationId): Promise<VoiceSettings> {
    return VoiceSettingsMapper.toSettings(await this.repository.findOneBy({ organizationId }));
  }

  /** One statement, whose update names only the columns sent: another save at once keeps its own. */
  async put(organizationId: OrganizationId, change: VoiceSettingsChange): Promise<void> {
    await this.repository.upsert({ organizationId, ...change }, ['organizationId']);
  }
}
