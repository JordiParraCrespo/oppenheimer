import { botGroupResponseSchema } from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class BotGroupResponseDto extends createZodDto(botGroupResponseSchema) {}
