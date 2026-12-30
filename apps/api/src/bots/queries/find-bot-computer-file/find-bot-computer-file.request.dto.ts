import { findBotComputerFileQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotComputerFileRequest extends createZodDto(findBotComputerFileQuerySchema) {}
