import { Inject, Injectable } from '@nestjs/common';
import { GRANTABLE_BOTS, type GrantableBot, type GrantableBotsPort } from './grantable-bots.port';

export type ChatGrantBot =
  | { kind: 'found'; bot: GrantableBot }
  | { kind: 'missing' }
  | { kind: 'ambiguous'; names: string[] };

/**
 * The bot an `allow_whatsapp_chat` call names, by id or by name, among the
 * caller's own bots: the chat is granted to it, so a name two bots share is
 * refused rather than guessed.
 */
@Injectable()
export class ChatGrantBotResolver {
  constructor(@Inject(GRANTABLE_BOTS) private readonly bots: GrantableBotsPort) {}

  async resolve(ownerId: string, ref: string): Promise<ChatGrantBot> {
    const { items } = await this.bots.listOwned(ownerId, { limit: 100 });
    const wanted = ref.trim().toLowerCase();
    const matches = items.filter(
      (bot) => bot.id === ref.trim() || bot.name.trim().toLowerCase() === wanted,
    );
    if (matches.length === 0) return { kind: 'missing' };
    if (matches.length > 1) return { kind: 'ambiguous', names: matches.map((bot) => bot.name) };
    return { kind: 'found', bot: matches[0] };
  }
}
