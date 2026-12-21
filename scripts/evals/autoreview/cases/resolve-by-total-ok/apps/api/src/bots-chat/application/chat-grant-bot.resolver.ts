import { Inject, Injectable } from '@nestjs/common';
import { GRANTABLE_BOTS, type GrantableBot, type GrantableBotsPort } from './grantable-bots.port';

export type ChatGrantBot =
  | { kind: 'found'; bot: GrantableBot }
  | { kind: 'missing' }
  | { kind: 'ambiguous'; names: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The bot an `allow_whatsapp_chat` call names, by id or by name, among the
 * caller's own bots: the chat is granted to it, so a name two bots share is
 * refused rather than guessed. Both are asked of the database, never looked
 * up in a page of the bots: the total decides whether a name is one bot.
 */
@Injectable()
export class ChatGrantBotResolver {
  constructor(@Inject(GRANTABLE_BOTS) private readonly bots: GrantableBotsPort) {}

  async resolve(ownerId: string, ref: string): Promise<ChatGrantBot> {
    const wanted = ref.trim();
    if (UUID.test(wanted)) {
      const bot = await this.bots.findOwnedById(ownerId, wanted);
      if (bot) return { kind: 'found', bot };
    }
    const { items, total } = await this.bots.findOwnedByName(ownerId, wanted, 2);
    if (total === 0) return { kind: 'missing' };
    if (total > 1) return { kind: 'ambiguous', names: items.map((bot) => bot.name) };
    return { kind: 'found', bot: items[0] };
  }
}
