import { voiceTranscriptionResponseSchema } from '@oppenheimer/api-contracts/voice';
import { createZodDto } from 'nestjs-zod';

/** A dictation's text, to put in the field the person dictated into. */
export class VoiceTranscriptionResponseDto extends createZodDto(voiceTranscriptionResponseSchema) {}
