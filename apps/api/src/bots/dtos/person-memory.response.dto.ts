import {
  personAboutResponseSchema,
  personFactPageMetaSchema,
  personFactPageResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class PersonAboutResponseDto extends createZodDto(personAboutResponseSchema) {}

export class PersonFactPageMetaDto extends createZodDto(personFactPageMetaSchema) {}

/** One page of the facts about the person that any of their bots keeps, newest first. */
export class PersonFactPageResponseDto extends createZodDto(personFactPageResponseSchema) {}
