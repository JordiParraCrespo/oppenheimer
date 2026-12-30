import {
  botComputerEntrySchema,
  botComputerFileResponseSchema,
  botComputerJobSchema,
  botComputerResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class BotComputerEntryDto extends createZodDto(botComputerEntrySchema) {}

export class BotComputerJobDto extends createZodDto(botComputerJobSchema) {}

export class BotComputerResponseDto extends createZodDto(botComputerResponseSchema) {}

export class BotComputerFileResponseDto extends createZodDto(botComputerFileResponseSchema) {}
