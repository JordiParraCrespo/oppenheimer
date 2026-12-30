import {
  voiceSettingsAvailableSchema,
  voiceSettingsResponseSchema,
} from '@oppenheimer/api-contracts/voice';
import { createZodDto } from 'nestjs-zod';

/** The providers a workspace can use for voice right now, each in the order it is tried. */
export class VoiceSettingsAvailableDto extends createZodDto(voiceSettingsAvailableSchema) {}

/** How a workspace hears and speaks: null is automatic, or the provider's default. */
export class VoiceSettingsResponseDto extends createZodDto(voiceSettingsResponseSchema) {}
