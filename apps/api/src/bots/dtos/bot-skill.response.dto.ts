import { botSkillResponseSchema } from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class BotSkillResponseDto extends createZodDto(botSkillResponseSchema) {}
