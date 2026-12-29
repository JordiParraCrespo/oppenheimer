import { Injectable } from '@nestjs/common';
import type { PersonAbout } from '../domain/bot.types';
import { encodePersonFactCursor } from '../domain/memory/person-fact-cursor.policy';
import type { PersonFactPage } from '../queries/find-person-facts/find-person-facts.query';
import { BotMemoryFactResponseMapper } from './bot-memory-fact-response.mapper';
import {
  PersonAboutResponseDto,
  type PersonFactPageResponseDto,
} from './person-memory.response.dto';

@Injectable()
export class PersonMemoryResponseMapper {
  private readonly facts = new BotMemoryFactResponseMapper();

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
