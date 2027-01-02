import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { HostId } from '@oppenheimer/shared';
import type {
  BotComputerLookMessage,
  BotComputerReadMessage,
  BotHomeWriteMessage,
} from '@oppenheimer/shared/protocol';
import type { LinkRegistryPort } from '../../links/application/link-registry.port';
import type { LinkRepliesPort, LinkReply } from '../../links/application/link-replies.port';
import { LINK_REGISTRY, LINK_REPLIES } from '../../links/links.di-tokens';
import type {
  BotComputerLookOutcome,
  BotComputerReadOutcome,
  BotComputerReadTarget,
  BotHomeFileOutcome,
  BotHomeFilesPort,
  BotHomeFileWrite,
} from '../application/home/bot-home-files.port';

/**
 * How long the runner has to answer a write: it waits up to two minutes for
 * the bot's running turn to end before it writes.
 */
export const BOT_HOME_WRITE_REPLY_MS = 135_000;

/** How long the runner has to list a home or read one of its files: a walk of the disk, no turn to wait for. */
export const BOT_COMPUTER_REPLY_MS = 15_000;

/**
 * `BotHomeFilesPort` over the runner link: `bot.home.write`, then the
 * `bot.home.written` or `command.failed` that names it. Sent only to a runner
 * whose hello named `bot.home.write`; an older one would never answer. The
 * Computer tab's `bot.computer.look` and `bot.computer.read` go the same way,
 * to a runner naming `bot.computer`.
 */
@Injectable()
export class RelayBotHomeFilesAdapter implements BotHomeFilesPort {
  constructor(
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    @Inject(LINK_REPLIES)
    private readonly replies: LinkRepliesPort,
  ) {}

  async write(hostId: HostId, change: BotHomeFileWrite): Promise<BotHomeFileOutcome> {
    const link = this.links.find(hostId);
    if (!link) return { kind: 'host_offline' };
    if (!link.capabilities.includes('bot.home.write')) return { kind: 'not_supported' };
    const message: BotHomeWriteMessage = {
      type: 'bot.home.write',
      commandId: randomUUID(),
      ...change,
    };
    // Waiting before sending, so an answer faster than this line cannot be missed.
    const pending = this.replies.expect(hostId, message.commandId, BOT_HOME_WRITE_REPLY_MS);
    if (!link.send(message)) {
      pending.cancel();
      return { kind: 'host_offline' };
    }
    const reply = await pending.reply;
    if (!reply) return { kind: 'timed_out' };
    if (reply.type === 'command.failed') {
      if (reply.code === 'BOTTURN_006') return { kind: 'no_home' };
      if (reply.code === 'BOTTURN_007') return { kind: 'changed' };
      return { kind: 'failed', code: reply.code, detail: reply.detail };
    }
    if (reply.type !== 'bot.home.written') return { kind: 'failed', code: 'UNEXPECTED_REPLY' };
    return { kind: 'written' };
  }

  async look(hostId: HostId, home: string): Promise<BotComputerLookOutcome> {
    const message: BotComputerLookMessage = {
      type: 'bot.computer.look',
      commandId: randomUUID(),
      home,
    };
    const answer = await this.ask(hostId, message);
    if ('kind' in answer) return answer;
    if (answer.type !== 'bot.computer.view') return { kind: 'failed', code: 'UNEXPECTED_REPLY' };
    const { type: _type, commandId: _commandId, ...view } = answer;
    return { kind: 'listed', view };
  }

  async read(
    hostId: HostId,
    home: string,
    target: BotComputerReadTarget,
  ): Promise<BotComputerReadOutcome> {
    const message: BotComputerReadMessage = {
      type: 'bot.computer.read',
      commandId: randomUUID(),
      home,
      ...target,
    };
    const answer = await this.ask(hostId, message);
    if ('kind' in answer) {
      // BOTTURN_013: no such file in the home; BOTTURN_009: no such job.
      if (
        answer.kind === 'failed' &&
        (answer.code === 'BOTTURN_013' || answer.code === 'BOTTURN_009')
      ) {
        return { kind: 'no_file' };
      }
      return answer;
    }
    if (answer.type !== 'bot.computer.file') return { kind: 'failed', code: 'UNEXPECTED_REPLY' };
    const { type: _type, commandId: _commandId, ...file } = answer;
    return { kind: 'read', file };
  }

  /** Sends a Computer-tab command and waits for its answer, or says why none came. */
  private async ask(
    hostId: HostId,
    message: BotComputerLookMessage | BotComputerReadMessage,
  ): Promise<
    | Exclude<LinkReply, { type: 'command.failed' }>
    | Extract<
        BotComputerReadOutcome,
        { kind: 'host_offline' | 'not_supported' | 'timed_out' | 'failed' }
      >
  > {
    const link = this.links.find(hostId);
    if (!link) return { kind: 'host_offline' };
    if (!link.capabilities.includes('bot.computer')) return { kind: 'not_supported' };
    const pending = this.replies.expect(hostId, message.commandId, BOT_COMPUTER_REPLY_MS);
    if (!link.send(message)) {
      pending.cancel();
      return { kind: 'host_offline' };
    }
    const reply = await pending.reply;
    if (!reply) return { kind: 'timed_out' };
    if (reply.type === 'command.failed') {
      return { kind: 'failed', code: reply.code, detail: reply.detail };
    }
    return reply;
  }
}
