import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { BotHomeBackupMessage, BotJobEndedMessage } from '@oppenheimer/shared/protocol';
import { RecordBotHomeBackupCommand } from '../../bots/commands/record-bot-home-backup/record-bot-home-backup.command';
import { WakeOnJobEndCommand } from '../../bots-chat/commands/wake-on-job-end/wake-on-job-end.command';
import type { RunnerLink } from '../../links/application/link-registry.port';

/**
 * What a host reports of its bots' homes. A backup is sent once per commit
 * of a home, at most once per turn, Settings write or job's end, and a job's
 * end once per job (again after a reconnect, which its wake's key absorbs),
 * so neither needs a bound of its own beyond the link's frame size and the
 * runner's four running jobs a bot.
 */
@Injectable()
export class BotHomeLinkProcessor {
  constructor(private readonly commandBus: CommandBus) {}

  async onBackup(link: RunnerLink, message: BotHomeBackupMessage): Promise<void> {
    await this.commandBus.execute(
      new RecordBotHomeBackupCommand({ hostId: link.hostId, backup: message }),
    );
  }

  async onJobEnded(link: RunnerLink, message: BotJobEndedMessage): Promise<void> {
    await this.commandBus.execute(new WakeOnJobEndCommand({ hostId: link.hostId, ended: message }));
  }
}
