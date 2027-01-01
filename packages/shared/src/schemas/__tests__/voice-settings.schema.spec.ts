import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOICE_SETTINGS,
  SYNTHESIS_VOICE_ID_MAX,
  synthesisVoiceFormSchema,
  transcribeVoiceSchema,
  VOICE_VOCABULARY_MAX_TERMS,
  VOICE_VOCABULARY_TERM_MAX,
  voiceSettingsSchema,
} from '../voice.schema.js';
import { heldAt, letters, limitsHeldBy, listOf } from './refused-at.spec-support.js';

/**
 * The voice choices the API stores and the console sends. What breaks if this
 * regresses: a model one provider lists saved for another (every call then a
 * 400 from the vendor), or a voice id with a slash reaching an ElevenLabs URL.
 */
const valid = (patch: Partial<typeof DEFAULT_VOICE_SETTINGS>) =>
  voiceSettingsSchema.safeParse({ ...DEFAULT_VOICE_SETTINGS, ...patch }).success;

describe('voiceSettingsSchema', () => {
  // What breaks this: a model sent without its provider, checked against nothing and stored beside another vendor's.
  it('takes one choice alone when all its fields are there, and no part of one', () => {
    const takes = (sent: object) => voiceSettingsSchema.safeParse(sent).success;
    expect(takes({ polishProvider: 'off', polishModel: null })).toBe(true);
    expect(takes({ transcriptionModel: 'whisper-1' })).toBe(false);
    expect(takes({ synthesisProvider: 'openai', synthesisModel: 'tts-1' })).toBe(false);
    expect(takes({})).toBe(false);
  });

  it('takes everything automatic, and a provider with a model and voice its catalog lists', () => {
    expect(valid({})).toBe(true);
    expect(
      valid({
        transcriptionProvider: 'groq',
        transcriptionModel: 'whisper-large-v3',
        synthesisProvider: 'openai',
        synthesisModel: 'tts-1-hd',
        synthesisVoice: 'nova',
        polishProvider: 'xai',
        polishModel: 'grok-4.6',
      }),
    ).toBe(true);
  });

  it('refuses a model or voice its provider does not list, or with no provider chosen', () => {
    expect(valid({ transcriptionProvider: 'groq', transcriptionModel: 'whisper-1' })).toBe(false);
    expect(valid({ transcriptionModel: 'whisper-1' })).toBe(false);
    expect(valid({ synthesisProvider: 'openai', synthesisVoice: 'Rachel' })).toBe(false);
    expect(valid({ polishProvider: 'off', polishModel: 'grok-4.6' })).toBe(false);
  });

  // What breaks this: Verse saved on tts-1, which OpenAI refuses on every voice note.
  it('refuses a voice the chosen model does not speak, and takes it on one that does', () => {
    const openai = { synthesisProvider: 'openai' as const, synthesisVoice: 'verse' };
    expect(valid({ ...openai, synthesisModel: 'tts-1' })).toBe(false);
    expect(valid({ ...openai, synthesisModel: 'tts-1-hd' })).toBe(false);
    expect(valid({ ...openai, synthesisModel: 'gpt-4o-mini-tts' })).toBe(true);
    expect(valid({ ...openai, synthesisModel: null })).toBe(true);
  });

  it("takes any ElevenLabs voice id from the account's library, but only as a path-safe id", () => {
    expect(valid({ synthesisProvider: 'elevenlabs', synthesisVoice: 'my-cloned_Voice1' })).toBe(
      true,
    );
    expect(valid({ synthesisProvider: 'elevenlabs', synthesisVoice: '../voices' })).toBe(false);
  });
});

it('holds a voice to its id, and a transcription to the words it is given', () => {
  expect(
    limitsHeldBy(synthesisVoiceFormSchema, (over) => ({
      voice: letters(SYNTHESIS_VOICE_ID_MAX + over),
    })),
  ).toEqual(heldAt('voice'));
  const everyTerm = listOf(
    VOICE_VOCABULARY_MAX_TERMS,
    () => `${letters(VOICE_VOCABULARY_TERM_MAX)}\n`,
  ).join('');
  expect(
    limitsHeldBy(transcribeVoiceSchema, (over) => ({ vocabulary: everyTerm + letters(over) })),
  ).toEqual(heldAt('vocabulary'));
});
