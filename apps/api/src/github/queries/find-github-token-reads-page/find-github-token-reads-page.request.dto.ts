import { paginationSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindGithubTokenReadsPageRequest extends createZodDto(paginationSchema) {}
