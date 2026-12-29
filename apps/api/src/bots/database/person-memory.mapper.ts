import { Injectable } from '@nestjs/common';
import type { PersonAbout } from '../domain/bot.types';
import { PersonMemoryOrmEntity } from './person-memory.orm-entity';

@Injectable()
export class PersonMemoryMapper {
  toDomain(record: PersonMemoryOrmEntity): PersonAbout {
    return {
      organizationId: record.organizationId,
      userId: record.userId,
      about: record.about,
      updatedAt: new Date(record.updatedAt),
    };
  }
}
