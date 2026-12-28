import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { SectionBotsSkeleton } from '../section-bots/section-bots-skeleton';
import { SectionBotsSearchSkeleton } from './section-bots-search-skeleton';

/** `SearchableSectionBots` before its code has arrived: the heading's skeleton with Search bots in it. */
export function SearchableSectionBotsSkeleton({ section }: { section: BotSection }) {
  return <SectionBotsSkeleton section={section} search={<SectionBotsSearchSkeleton />} />;
}
