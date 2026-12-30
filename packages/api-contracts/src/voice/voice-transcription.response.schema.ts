import { VOICE_PROVIDERS } from '@oppenheimer/shared';
import { z } from 'zod';

/** A dictation's text, to put in the field the person dictated into. */
export const voiceTranscriptionResponseSchema = z
  .object({
    text: z.string().meta({
      description:
        'The transcript as writing: fillers and false starts gone, names spelled as the vocabulary has them.',
    }),
    raw: z.string().meta({
      description: 'What the speech model heard, word for word. Equals `text` when no polish ran.',
    }),
    provider: z.enum(VOICE_PROVIDERS).meta({
      description:
        "Who heard it: the workspace's ChatGPT sign-in, or the deployment's own speech-to-text server.",
    }),
    polished: z.boolean().meta({
      description:
        'Whether `text` is the polish, or the raw transcript because no polish ran or was quick enough.',
    }),
  })
  .meta({ id: 'VoiceTranscriptionResponseDto' });
