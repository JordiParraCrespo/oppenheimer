import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { UserSettingsEntity } from '../domain/user-settings.entity';
import { UserSettingsOrmEntity } from './user-settings.orm-entity';

@Injectable()
export class ProfileMapper implements PersistenceMapper<UserSettingsEntity, UserSettingsOrmEntity> {
  toPersistence(entity: UserSettingsEntity): UserSettingsOrmEntity {
    const record = new UserSettingsOrmEntity();
    record.userId = entity.userId;
    record.theme = entity.theme;
    record.locale = entity.locale;
    record.density = entity.density;
    record.weeklyDigest = entity.weeklyDigest;
    record.productUpdates = entity.productUpdates;
    record.claudeRemoteControl = entity.claudeRemoteControl;
    record.attentionIdleSeconds = entity.attentionIdleSeconds;
    return record;
  }

  toDomain(record: UserSettingsOrmEntity): UserSettingsEntity {
    return UserSettingsEntity.create({
      id: record.userId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        theme: record.theme,
        locale: record.locale,
        density: record.density,
        weeklyDigest: record.weeklyDigest,
        productUpdates: record.productUpdates,
        claudeRemoteControl: record.claudeRemoteControl,
        attentionIdleSeconds: record.attentionIdleSeconds,
      },
    });
  }
}
