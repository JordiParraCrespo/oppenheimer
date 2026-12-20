import { previewBotSkillInstallSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class PreviewBotSkillInstallRequest extends createZodDto(previewBotSkillInstallSchema) {}
