import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { BotHomeWriteMessage } from '@oppenheimer/shared/protocol';
import type {
  BotHomeFileOutcome,
  BotHomeFilesPort,
  BotHomeFileWrite,
} from '../../bots/application/bot-home-files.port';
import type { LinkRegistryPort } from '../application/link-registry.port';
import type { LinkRepliesPort } from '../application/link-replies.port';
import { LINK_REGISTRY, LINK_REPLIES } from '../links.di-tokens';

/**
 * How long the runner has to answer a write: it waits up to two minutes for
 * the bot's running turn to end before it writes.
 */
export const BOT_HOME_WRITE_REPLY_MS = 135_000;

/**
 * `BotHomeFilesPort` over the runner link: `bot.home.write`, then the
 * `bot.home.written` or `command.failed` that names it. Sent only to a runner
 * whose hello named `bot.home.write`; an older one would never answer.
 */
@Injectable()
export class RelayBotHomeFilesAdapter implements BotHomeFilesPort {
  constructor(
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    @Inject(LINK_REPLIES)
    private readonly replies: LinkRepliesPort,
  ) {}

  async write(hostId: string, change: BotHomeFileWrite): Promise<BotHomeFileOutcome> {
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
}
