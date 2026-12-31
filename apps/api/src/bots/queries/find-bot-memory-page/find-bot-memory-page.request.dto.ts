import { findBotMemoryPageSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotMemoryPageRequest extends createZodDto(findBotMemoryPageSchema) {}
