import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { TranscribeWhatsappVoiceNoteCommand } from '../../../whatsapp/commands/transcribe-whatsapp-voice-note/transcribe-whatsapp-voice-note.command';
import { whatsappMessageOf } from '../../domain/channels/bot-whatsapp-turn.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type {
  BotOpeningMediaReaderPort,
  BotOpeningMediaReading,
} from '../messages/bot-opening-media-reader.port';

/**
 * The owner's WhatsApp voice note, read when its turn starts: the whatsapp
 * module fetches it from the host and transcribes it, and answers its words or
 * why they could not be heard. The note is the message the turn's key names.
 */
@Injectable()
export class BotWhatsappVoiceNoteResolver implements BotOpeningMediaReaderPort {
  readonly kind = 'whatsapp_voice_note';

  constructor(private readonly commands: CommandBus) {}

  async read(turn: BotTurnEntity): Promise<BotOpeningMediaReading> {
    const source = whatsappMessageOf(turn.sourceKey);
    if (!source) return { words: promptText('core/turn-voice-note') };
    const words = await this.commands.execute<TranscribeWhatsappVoiceNoteCommand, string>(
      new TranscribeWhatsappVoiceNoteCommand({
        organizationId: turn.organizationId,
        accountId: source.whatsappAccountId,
        messageRowId: source.messageRowId,
      }),
    );
    return { words };
  }
}
