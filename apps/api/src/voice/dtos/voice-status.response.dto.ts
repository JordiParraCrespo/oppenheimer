import { voiceStatusResponseSchema } from '@oppenheimer/api-contracts/voice';
import { createZodDto } from 'nestjs-zod';

/** Whether a workspace can dictate, and on what. */
export class VoiceStatusResponseDto extends createZodDto(voiceStatusResponseSchema) {}
