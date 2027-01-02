import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OutboxService, TypeOrmRepositoryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import type { Repository } from 'typeorm';
import type { ClaudeRemoteControlLookupPort } from '../application/claude-remote-control-lookup.port';
import { UserSettingsEntity } from '../domain/user-settings.entity';
import { ProfileMapper } from './profile.mapper';
import { UserSettingsOrmEntity } from './user-settings.orm-entity';
import type { UserSettingsRepositoryPort } from './user-settings.repository.port';

@Injectable()
export class UserSettingsRepository
  extends TypeOrmRepositoryBase<UserSettingsEntity, UserSettingsOrmEntity>
  implements UserSettingsRepositoryPort, ClaudeRemoteControlLookupPort
{
  protected override readonly idColumn = 'userId';

  constructor(
    @InjectRepository(UserSettingsOrmEntity)
    protected readonly repository: Repository<UserSettingsOrmEntity>,
    protected readonly mapper: ProfileMapper,
    protected readonly outbox: OutboxService,
  ) {
    super();
  }

  async findClaudeRemoteControl(userId: UserId): Promise<Option<boolean>> {
    const row = await this.repository.findOne({
      select: { userId: true, claudeRemoteControl: true },
      where: { userId },
    });
    return row ? Some(row.claudeRemoteControl) : None;
  }

  async edit(
    userId: UserId,
    change: (settings: UserSettingsEntity) => void,
  ): Promise<UserSettingsEntity> {
    return this.outbox.transaction(async (manager) => {
      const repository = manager.getRepository(UserSettingsOrmEntity);
      // A row that is not there cannot be locked, so a first save makes it
      // first; a second one arriving with it waits here for its commit.
      await repository
        .createQueryBuilder()
        .insert()
        .values(this.mapper.toPersistence(UserSettingsEntity.createDefault(userId)))
        .orIgnore()
        .updateEntity(false)
        .execute();
      const record = await repository.findOneOrFail({
        where: { userId },
        lock: { mode: 'for_no_key_update' },
      });
      const settings = this.mapper.toDomain(record);
      change(settings);
      // `save` writes the columns that differ from the locked row, and no others.
      await repository.save(this.mapper.toPersistence(settings));
      await this.outbox.stageEvents(manager, settings.domainEvents);
      settings.clearEvents();
      return settings;
    });
  }
}
