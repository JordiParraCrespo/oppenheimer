import { listSlackAccountsPageQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindSlackAccountsPageRequest extends createZodDto(listSlackAccountsPageQuerySchema) {}
