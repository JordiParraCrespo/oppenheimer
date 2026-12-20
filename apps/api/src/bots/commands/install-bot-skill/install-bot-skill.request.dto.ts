import { installBotSkillSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class InstallBotSkillRequest extends createZodDto(installBotSkillSchema) {}
