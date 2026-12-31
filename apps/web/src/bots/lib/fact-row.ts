import type { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import type { BotMemoryScope } from '@oppenheimer/shared/schemas/bot';

/**
 * How a fact's row reads, as keys under `bots.settings.memory`: whether
 * another of the person's bots shared it (muted, read only), the tag it
 * carries (about the person, or only looked up; none for a fact in mind about
 * the work), and its line (who wrote it).
 *
 * Read on a bot's page (`{ botId }`), or on the account's Settings → Memory
 * (`{ account: true }`), where every fact is about the reader and changed on
 * the bot that keeps it: never shared, no "about you" tag, and a line that
 * names that bot.
 */
export interface FactRowModel {
  shared: boolean;
  kind: 'aboutYou' | 'lookedUp' | null;
  meta:
    | 'sharedBy'
    | 'learned'
    | 'editedByYou'
    | 'addedByYou'
    | 'learnedBy'
    | 'editedByYouOn'
    | 'addedByYouOn';
  /** The day its line names: when it was reworded by the person, else when it was first kept, which a tidy-up leaves. */
  date: Date;
}

export type FactRowPlace = { botId: string } | { account: true };

function factKind(fact: BotMemoryFactEntity, onAccount: boolean): FactRowModel['kind'] {
  if (fact.scope === 'person' && !onAccount) return 'aboutYou';
  return fact.tier === 'log' ? 'lookedUp' : null;
}

/** The menu's words for moving a fact to the other scope: a person's fact names the bot that would keep it, where that is known. */
export function scopeMove(scope: BotMemoryScope, keptBy: string | undefined) {
  if (scope === 'bot') return 'toPerson';
  return keptBy === undefined ? 'toBot' : 'toBotNamed';
}

export function factRowModel(fact: BotMemoryFactEntity, place: FactRowPlace): FactRowModel {
  const onAccount = 'account' in place;
  const shared = !onAccount && fact.isSharedWith(place.botId);
  const kind = factKind(fact, onAccount);
  const date = fact.source === 'user' && fact.isEdited ? fact.updatedAt : fact.createdAt;
  if (shared) return { shared, kind, date, meta: 'sharedBy' };
  if (fact.source === 'bot')
    return { shared, kind, date, meta: onAccount ? 'learnedBy' : 'learned' };
  if (fact.isEdited)
    return { shared, kind, date, meta: onAccount ? 'editedByYouOn' : 'editedByYou' };
  return { shared, kind, date, meta: onAccount ? 'addedByYouOn' : 'addedByYou' };
}
