import { Injectable } from '@nestjs/common';
import { BotMemoryFactMapper } from './bot-memory-fact.mapper';
import { PersonMemoryOrmEntity } from './database/person-memory.orm-entity';
import type { PersonAbout } from './domain/bot.types';
import { encodePersonFactCursor } from './domain/memory/person-fact-cursor.policy';
import {
  PersonAboutResponseDto,
  type PersonFactPageResponseDto,
} from './dtos/person-memory.response.dto';
import type { PersonFactPage } from './queries/find-person-facts/find-person-facts.query';

@Injectable()
export class PersonMemoryMapper {
  private readonly facts = new BotMemoryFactMapper();

  toDomain(record: PersonMemoryOrmEntity): PersonAbout {
    return {
      organizationId: record.organizationId,
      userId: record.userId,
      about: record.about,
      updatedAt: new Date(record.updatedAt),
    };
  }

  toResponse(about: PersonAbout): PersonAboutResponseDto {
    const dto = new PersonAboutResponseDto();
    dto.about = about.about;
    dto.updatedAt = about.updatedAt?.toISOString() ?? null;
    return dto;
  }

  /** `GET /bot-memory/person/facts`: a page of the facts about the person, each as its bot keeps it. */
  toFactPageResponse(page: PersonFactPage, limit: number): PersonFactPageResponseDto {
    return {
      data: page.items.map((fact) => this.facts.toResponse(fact)),
      meta: {
        limit,
        nextCursor: page.next ? encodePersonFactCursor(page.next) : null,
        total: page.total,
      },
    };
  }
}
