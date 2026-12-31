import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { PersonAbout } from '../domain/bot.types';

/** What a person wrote about themselves for their bots, one text per workspace. */
export interface PersonMemoryRepositoryPort {
  /** Theirs, or an empty text never saved when they wrote nothing. */
  find(organizationId: OrganizationId, userId: UserId): Promise<PersonAbout>;
  /** Writes it over whatever was there, and answers it as saved. */
  put(organizationId: OrganizationId, userId: UserId, about: string): Promise<PersonAbout>;
}
