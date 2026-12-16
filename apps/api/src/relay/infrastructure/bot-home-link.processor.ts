import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { BotHomeBackupMessage } from '@oppenheimer/shared/protocol';
import { RecordBotHomeBackupCommand } from '../../bots/commands/record-bot-home-backup/record-bot-home-backup.command';
import type { RunnerLink } from '../../links/application/link-registry.port';

/**
 * What a host reports of its bots' homes. A backup is sent once per commit
 * of a home, at most once per turn or Settings write, so it needs no bound
 * of its own beyond the link's frame size.
 */
@Injectable()
export class BotHomeLinkProcessor {
  constructor(private readonly commandBus: CommandBus) {}

  async onBackup(link: RunnerLink, message: BotHomeBackupMessage): Promise<void> {
    await this.commandBus.execute(
      new RecordBotHomeBackupCommand({ hostId: link.hostId, backup: message }),
    );
  }
}
