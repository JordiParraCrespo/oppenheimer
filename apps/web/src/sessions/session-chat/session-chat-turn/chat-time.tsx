import { useNow } from '@oppenheimer/design-system-web';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { formatDayTime, useLocale } from '@oppenheimer/frontend-web';

/** When a message was sent or a turn ended, with its day once that is not today. */
export function ChatTime({ at }: { at: Date }) {
  return formatDayTime(at, useNow(CORE_CONFIG.clock.everyMinuteMs), useLocale());
}
