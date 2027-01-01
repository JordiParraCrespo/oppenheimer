import { FakeClock, Time } from '@oppenheimer/backend-core';
import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
import { oggOpus } from '../../../__tests__/ogg-opus.spec-support';
import { expectVoiceError, voiceRejectionOf } from '../../../__tests__/voice-errors.spec-support';
import {
  spokenAudioFake,
  voiceSettingsRepositoryFake,
} from '../../../__tests__/voice-ports.spec-support';
import type { Synthesizer } from '../../../application/synthesis/synthesis-provider.port';
import { SynthesisProviderRegistry } from '../../../application/synthesis/synthesis-provider.registry';
import { VoiceSynthesisResolver } from '../../../application/synthesis/voice-synthesis.resolver';
import {
  VoiceSynthesisTextInvalidError,
  VoiceSynthesisUnavailableError,
} from '../../../application/voice-errors.factory';
import { VoiceErrors } from '../../../domain/voice.errors';
import { SynthesizeSpeechCommand } from '../synthesize-speech.command';
import { SynthesizeSpeechCommandHandler } from '../synthesize-speech.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * Speaking a bot's text over a double of one voice and the workspace's
 * settings: the text judged before anything is spent, the answer judged by
 * its bytes after, so only a playable Ogg/Opus note of a voice note's length
 * comes back. Who speaks is `VoiceSynthesisResolver`'s spec; the HTTP is each
 * gateway's.
 */
function speech(
  answer: Buffer | Error,
  { configured = true, settings = DEFAULT_VOICE_SETTINGS, peak = 0.5 } = {} as {
    configured?: boolean;
    settings?: VoiceSettings;
    peak?: number;
  },
) {
  const voice: Synthesizer<null> = {
    id: 'speech_key',
    availableFor: async () => configured,
    grantFor: async () => null,
    synthesize: vi.fn(async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    }),
  };
  const repository = voiceSettingsRepositoryFake({
    find: async () => settings,
  });
  const resolver = new VoiceSynthesisResolver(
    new SynthesisProviderRegistry([voice]),
    spokenAudioFake({
      peak: async () => peak,
    }),
  );
  return { voice, handler: new SynthesizeSpeechCommandHandler(resolver, repository, clock) };
}

const speak = (text: string) =>
  new SynthesizeSpeechCommand({ organizationId: testId('org-1'), text });

describe('SynthesizeSpeechCommandHandler', () => {
  it('speaks the trimmed text and answers the audio with how long it runs', async () => {
    const audio = oggOpus(312 + 48_000 * 4);
    const { voice, handler } = speech(audio);
    await expect(handler.execute(speak('  See you Tuesday.  '))).resolves.toEqual({
      data: audio,
      mimetype: 'audio/ogg; codecs=opus',
      seconds: 4,
    });
    expect(voice.synthesize).toHaveBeenCalledWith('See you Tuesday.', null, {
      model: null,
      voice: null,
    });
  });

  it('refuses an empty or too long text with VOICE_011, spending nothing', async () => {
    const { voice, handler } = speech(oggOpus(96_000));
    for (const [text, length] of [
      ['   ', 0],
      ['a'.repeat(601), 601],
    ] as const) {
      const error = await voiceRejectionOf(handler.execute(speak(text)));

      expect(error).toMatchObject({ code: 'VOICE_011' });
      expectVoiceError(error, VoiceSynthesisTextInvalidError, VoiceErrors.SYNTHESIS_TEXT_INVALID, {
        detail: `Speak 1 to 600 characters; this is ${length}.`,
      });
    }
    expect(voice.synthesize).not.toHaveBeenCalled();
  });

  it('refuses with VOICE_008 when the workspace has no provider that speaks', async () => {
    const { voice, handler } = speech(oggOpus(96_000), { configured: false });
    await expect(handler.execute(speak('Hi.'))).rejects.toMatchObject({ code: 'VOICE_008' });
    expect(voice.synthesize).not.toHaveBeenCalled();
  });

  // What breaks this: an MP3 from a misconfigured server sent as a voice note nobody can play.
  it.each([
    [
      'is not Ogg/Opus',
      speech(Buffer.from('ID3 mp3')),
      'The text-to-speech provider (speech_key) did not answer Ogg/Opus audio.',
    ],
    [
      'plays no sound',
      speech(oggOpus(312 + 48_000 * 9), { peak: 0 }),
      'The text-to-speech provider (speech_key) answered audio that plays no sound.',
    ],
    [
      'runs past two minutes',
      speech(oggOpus(312 + 48_000 * 121)),
      'The speech runs 121 seconds; a voice note runs 120 at most.',
    ],
  ])('refuses audio that %s with VOICE_009', async (_case, { handler }, detail) => {
    const error = await voiceRejectionOf(handler.execute(speak('Hi.')));

    expect(error).toMatchObject({ code: 'VOICE_009' });
    expectVoiceError(error, VoiceSynthesisUnavailableError, VoiceErrors.SYNTHESIS_UNAVAILABLE, {
      detail,
    });
  });
});
