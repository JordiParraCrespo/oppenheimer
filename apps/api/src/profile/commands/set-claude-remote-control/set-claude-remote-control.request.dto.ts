import { updateClaudeRemoteControlSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class SetClaudeRemoteControlRequest extends createZodDto(updateClaudeRemoteControlSchema) {}
