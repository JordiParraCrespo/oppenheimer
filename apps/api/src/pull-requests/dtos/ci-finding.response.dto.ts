import { ciFindingResponseSchema } from '@oppenheimer/api-contracts/pull-requests';
import { createZodDto } from 'nestjs-zod';

/** What one failing check on the head came to. */
export class CiFindingResponseDto extends createZodDto(ciFindingResponseSchema) {}
