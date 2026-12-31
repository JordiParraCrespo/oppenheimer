import { type BotMemoryFactEntity, factOverBy } from '@oppenheimer/frontend-consumer';
import { dateFormatter, todayIn } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';
import { factRowModel } from '../../../../../../lib/fact-row';
import type { MemoryRow } from '../../../lib/memory-draft';

export interface NoteFor {
  botId: string;
  botName: string;
  now: number;
  locale: string;
  t: TFunction;
  /** After a refused save, the lines whose facts read differently now or are gone. */
  outdated: readonly string[];
}

/** "today", or the day, with its year when that is another. */
function dayOf(date: Date, { now, locale, t }: NoteFor): string {
  if (todayIn(date.getTime()) === todayIn(now)) return t('bots.chat.file.memory.today');
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
  return dateFormatter(locale, { day: 'numeric', month: 'short', year }).format(date);
}

function whoWrote(fact: BotMemoryFactEntity, on: NoteFor): string {
  const { t, botId, botName } = on;
  const { meta, kind, date } = factRowModel(fact, { botId });
  const wrote = t(`bots.settings.memory.${meta === 'learned' ? 'learnedBy' : meta}`, {
    bot: botName,
    date: dayOf(date, on),
  });
  // The part it is in says the rest: that it is in mind, or looked up.
  return kind === 'aboutYou' ? `${wrote} · ${t('bots.settings.memory.aboutYou')}` : wrote;
}

/** What stands under a line: who wrote it and when, or what a save would do to it that its text does not say. */
export function lineNote(row: MemoryRow, on: NoteFor): string {
  const { t } = on;
  const { id, fact } = row;
  const content = row.content.trim();
  const over = row.touched ? factOverBy(content) : 0;
  if (over > 0) return t('bots.chat.file.memory.tooLong', { count: over });
  if (on.outdated.includes(id)) {
    return fact
      ? t('bots.chat.file.memory.readsNow', { content: fact.content })
      : t('bots.chat.file.memory.gone');
  }
  if (row.stored && content === '') return t('bots.chat.file.memory.forgotten');
  const date = t('bots.chat.file.memory.now');
  if (!row.stored) return t('bots.settings.memory.addedByYou', { date });
  if (!fact || content !== fact.content) return t('bots.settings.memory.editedByYou', { date });
  return whoWrote(fact, on);
}
