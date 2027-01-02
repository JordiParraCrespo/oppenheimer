import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { type VoiceTranscriptionDto, vocabularyTerms } from '@oppenheimer/shared';
import { PolishModelResolver } from '../../application/polish/polish-model.resolver';
import { VoicePolishResolver } from '../../application/polish/voice-polish.resolver';
import { VoiceTranscriptionResolver } from '../../application/transcription/voice-transcription.resolver';
import {
  VoiceAudioMissingError,
  VoiceUnsupportedAudioError,
} from '../../application/voice-errors.factory';
import type { VoiceSettingsRepositoryPort } from '../../database/voice-settings.repository.port';
import { isPcmWav } from '../../domain/voice-audio.policy';
import { speechPrompt } from '../../domain/voice-speech.policy';
import { VoiceTranscriptionResponseMapper } from '../../dtos/voice-transcription-response.mapper';
import { VOICE_SETTINGS_REPOSITORY } from '../../voice.di-tokens';
import { TranscribeVoiceCommand } from './transcribe-voice.command';

/**
 * One dictation: the clip is judged by its bytes, heard by the provider the
 * workspace chose (Settings → Model providers) or the first one it has, then
 * tidied into writing on the model it chose for that. The vocabulary goes to both: to the speech model as names to expect,
 * where it fixes a name at the source, and to the polish, which spells what got
 * through. Nothing is kept: the audio and the transcript live for this request,
 * and what the person sends afterwards is whatever they keep of it.
 *
 * It answers the transcript rather than an id, like the session attachment
 * upload: the result is about this request, not an aggregate to read back.
 */
@CommandHandler(TranscribeVoiceCommand)
export class TranscribeVoiceCommandHandler
  implements ICommandHandler<TranscribeVoiceCommand, VoiceTranscriptionDto>
{
  constructor(
    private readonly transcription: VoiceTranscriptionResolver,
    private readonly polish: VoicePolishResolver,
    private readonly polishModels: PolishModelResolver,
    @Inject(VOICE_SETTINGS_REPOSITORY) private readonly settings: VoiceSettingsRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: TranscribeVoiceCommand): Promise<VoiceTranscriptionDto> {
    requireOrganization(command.organizationId);
    if (!command.audio?.length) throw new VoiceAudioMissingError();
    if (!isPcmWav(command.audio)) {
      throw new VoiceUnsupportedAudioError({
        detail: 'Send the recording as a WAV file of 16-bit PCM, mono or stereo.',
      });
    }

    const vocabulary = vocabularyTerms(command.vocabulary);
    const now = this.clock.now().toDate();
    const settings = await this.settings.find(command.organizationId);
    const heard = await this.transcription.hear(
      command.organizationId,
      { data: command.audio, language: command.language, prompt: speechPrompt(vocabulary) },
      now,
      { provider: settings.transcriptionProvider, model: settings.transcriptionModel },
    );
    const target = heard.raw
      ? await this.polishModels.targetFor(command.organizationId, settings, heard.polishOn, now)
      : { polish: false as const };
    const polished = target.polish
      ? await this.polish.polish(heard.raw, vocabulary, target.model)
      : null;
    return VoiceTranscriptionResponseMapper.toResponse(heard, polished);
  }
}
