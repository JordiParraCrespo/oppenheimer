import { installUploadedBotSkillSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class InstallUploadedBotSkillRequest extends createZodDto(installUploadedBotSkillSchema) {}
