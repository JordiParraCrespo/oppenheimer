import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { PERSON_MEMORY_REPOSITORY } from '../../bots.di-tokens';
import type { PersonMemoryRepositoryPort } from '../../database/person-memory.repository.port';
import type { PersonAbout } from '../../domain/bot.types';
import { FindPersonAboutQuery } from './find-person-about.query';

/** Settings → Memory, About you: what the caller wrote, in every bot of theirs' prompt. */
@QueryHandler(FindPersonAboutQuery)
export class FindPersonAboutQueryHandler
  implements IQueryHandler<FindPersonAboutQuery, PersonAbout>
{
  constructor(
    @Inject(PERSON_MEMORY_REPOSITORY) private readonly people: PersonMemoryRepositoryPort,
  ) {}

  execute({ scope }: FindPersonAboutQuery): Promise<PersonAbout> {
    const organizationId = scope.organizationId;
    requireOrganization(organizationId);
    return this.people.find(organizationId, scope.userId);
  }
}
