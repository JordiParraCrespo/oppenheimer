import { VOICE_PROVIDERS } from '@oppenheimer/shared';
import { z } from 'zod';

/** Whether a workspace can dictate, and on what. */
export const voiceStatusResponseSchema = z
  .object({
    available: z.boolean().meta({ description: 'At least one provider can hear a recording.' }),
    providers: z
      .array(z.enum(VOICE_PROVIDERS))
      .meta({ description: 'The providers available, in the order a dictation tries them.' }),
  })
  .meta({ id: 'VoiceStatusResponseDto' });
