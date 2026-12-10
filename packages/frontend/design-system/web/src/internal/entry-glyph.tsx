import { AlarmClockIcon, CircleCheckIcon } from 'lucide-react';

import { cn } from '../lib/utils';
import type { CalendarEntryKind } from '../components/month-calendar';

/**
 * The mark a calendar entry's kind wears before its title, in its tone: a
 * check for a task (green once done), an alarm clock for an automation run,
 * nothing for an event. `md` is the rail's card; `sm` everywhere on the grids.
 */
function EntryGlyph({ kind, done = false, size = 'sm' }: { kind: CalendarEntryKind; done?: boolean; size?: 'sm' | 'md' }) {
  if (kind === 'task')
    return (
      <CircleCheckIcon
        aria-hidden
        className={cn('shrink-0', size === 'md' ? 'size-3.5' : 'size-3', done ? 'text-success' : 'text-(--tone)')}
      />
    );
  if (kind === 'automation')
    return <AlarmClockIcon aria-hidden className={cn('shrink-0 text-(--tone)', size === 'md' ? 'size-3.5' : 'size-[11px]')} />;
  return null;
}

export { EntryGlyph };
