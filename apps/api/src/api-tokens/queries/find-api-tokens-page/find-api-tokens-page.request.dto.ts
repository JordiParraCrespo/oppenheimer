import { listApiTokensPageQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindApiTokensPageRequest extends createZodDto(listApiTokensPageQuerySchema) {}
