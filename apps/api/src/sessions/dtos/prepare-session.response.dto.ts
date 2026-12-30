import { prepareSessionResponseSchema } from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

export class PrepareSessionResponseDto extends createZodDto(prepareSessionResponseSchema) {}
