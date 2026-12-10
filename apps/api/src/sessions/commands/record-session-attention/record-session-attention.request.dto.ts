import { recordSessionAttentionSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class RecordSessionAttentionRequest extends createZodDto(recordSessionAttentionSchema) {}
