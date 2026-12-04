import { updateAttentionIdleSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class SetAttentionIdleRequest extends createZodDto(updateAttentionIdleSchema) {}
