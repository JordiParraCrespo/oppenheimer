import { useOncePer } from '@oppenheimer/frontend-core/react';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { sectionBotCounts } from '../lib/section-bot-count';

/** Keeps how many bots `section` drew, for its next placeholder (`rememberedBotCount`). */
export function useRememberSectionBotCount(section: BotSection, count: number) {
  useOncePer(`${section}:${count}`, () => sectionBotCounts.write(section, String(count)));
}
