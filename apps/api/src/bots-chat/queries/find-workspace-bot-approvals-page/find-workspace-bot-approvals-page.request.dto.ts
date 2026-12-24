import { findWorkspaceBotApprovalsPageSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindWorkspaceBotApprovalsPageRequest extends createZodDto(
  findWorkspaceBotApprovalsPageSchema,
) {}
