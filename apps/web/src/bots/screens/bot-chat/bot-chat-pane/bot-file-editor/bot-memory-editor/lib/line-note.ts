import { type BotMemoryFactEntity, factOverBy } from '@oppenheimer/frontend-consumer';
import { dateFormatter, todayIn } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';
import { factRowModel } from '../../../../../../lib/fact-row';
import type { MemoryRow } from '../../../lib/memory-draft';

/** "today", or the day, with its year when that is another. */
function dayOf(date: Date, now: number, locale: string, t: TFunction): string {
  if (todayIn(date.getTime()) === todayIn(now)) return t('bots.chat.file.memory.today');
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
  return dateFormatter(locale, { day: 'numeric', month: 'short', year }).format(date);
}

function whoWrote(
  { fact, content }: Pick<MemoryRow, 'content'> & { fact: BotMemoryFactEntity | null },
  { botId, botName, now, locale, t }: NoteFor,
): string {
  const justNow = t('bots.chat.file.memory.now');
  if (!fact) return t('bots.settings.memory.addedByYou', { date: justNow });
  if (content.trim() !== fact.content) {
    return t('bots.settings.memory.editedByYou', { date: justNow });
  }
  const { meta, kind } = factRowModel(fact, { botId });
  const wrote = t(`bots.settings.memory.${meta === 'learned' ? 'learnedBy' : meta}`, {
    bot: botName,
    date: dayOf(fact.updatedAt, now, locale, t),
  });
  // The part it is in says the rest: that it is in mind, or looked up.
  return kind === 'aboutYou' ? `${wrote} · ${t('bots.settings.memory.aboutYou')}` : wrote;
}

export interface NoteFor {
  botId: string;
  botName: string;
  now: number;
  locale: string;
  t: TFunction;
}

/** What stands under a line: who wrote it and when, or what a save would do to it that its text does not say. */
export function lineNote(row: MemoryRow, on: NoteFor): string {
  const over = row.touched ? factOverBy(row.content) : 0;
  if (over > 0) return on.t('bots.chat.file.memory.tooLong', { count: over });
  if (row.fact && row.content.trim() === '') return on.t('bots.chat.file.memory.forgotten');
  return whoWrote(row, on);
}
