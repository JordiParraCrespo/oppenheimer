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
    transcriptionProvider: z.enum(VOICE_PROVIDERS).nullable().meta({
      description: 'Who turns speech into text; null for automatic: the first one available.',
    }),
    transcriptionModel: z
      .string()
      .nullable()
      .meta({ description: 'The chosen provider’s model; null for that provider’s default.' }),
    synthesisProvider: z
      .enum(SYNTHESIS_PROVIDERS)
      .nullable()
      .meta({ description: 'Who speaks; null for automatic: the first one available.' }),
    synthesisModel: z
      .string()
      .nullable()
      .meta({ description: 'The chosen provider’s model; null for that provider’s default.' }),
    synthesisVoice: z
      .string()
      .nullable()
      .meta({ description: 'The chosen provider’s voice; null for that provider’s default.' }),
    polishProvider: z.enum(POLISH_CHOICES).nullable().meta({
      description:
        'Who cleans up a transcript, or `off` for nobody; null for automatic: the sign-in that heard the clip, else the deployment’s own model.',
    }),
    polishModel: z
      .string()
      .nullable()
      .meta({ description: 'The chosen provider’s model; null for that provider’s default.' }),
    available: voiceSettingsAvailableSchema,
  })
  .meta({ id: 'VoiceSettingsResponseDto' });
