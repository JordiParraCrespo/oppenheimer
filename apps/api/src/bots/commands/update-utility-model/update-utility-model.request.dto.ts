import { utilityModelSettingsSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class UpdateUtilityModelRequest extends createZodDto(utilityModelSettingsSchema) {}
