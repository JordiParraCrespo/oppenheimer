import { listHostsPageQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindHostsPageRequest extends createZodDto(listHostsPageQuerySchema) {}
