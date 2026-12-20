import { lookupInboxMarksSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class LookupInboxMarksRequest extends createZodDto(lookupInboxMarksSchema) {}
