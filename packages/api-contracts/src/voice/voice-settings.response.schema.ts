import {
  BOT_PROVIDERS,
  POLISH_CHOICES,
  SYNTHESIS_PROVIDERS,
  VOICE_PROVIDERS,
} from '@oppenheimer/shared';
import { z } from 'zod';

/** The providers a workspace can use for voice right now, each in the order it is tried. */
export const voiceSettingsAvailableSchema = z
  .object({
    transcription: z.array(z.enum(VOICE_PROVIDERS)),
    synthesis: z.array(z.enum(SYNTHESIS_PROVIDERS)),
    polish: z.array(z.enum(BOT_PROVIDERS)),
  })
  .meta({ id: 'VoiceSettingsAvailableDto' });

/** How a workspace hears and speaks: null is automatic, or the provider's default. */
export const voiceSettingsResponseSchema = z
  .object({
    transcriptionProvider: z.enum(VOICE_PROVIDERS).nullable(),
    transcriptionModel: z.string().nullable(),
    synthesisProvider: z.enum(SYNTHESIS_PROVIDERS).nullable(),
    synthesisModel: z.string().nullable(),
    synthesisVoice: z.string().nullable(),
    polishProvider: z.enum(POLISH_CHOICES).nullable(),
    polishModel: z.string().nullable(),
    available: voiceSettingsAvailableSchema,
  })
  .meta({ id: 'VoiceSettingsResponseDto' });
