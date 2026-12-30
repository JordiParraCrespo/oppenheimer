import { hostPreferencesChangeSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class UpdateHostPreferencesRequest extends createZodDto(hostPreferencesChangeSchema) {}
