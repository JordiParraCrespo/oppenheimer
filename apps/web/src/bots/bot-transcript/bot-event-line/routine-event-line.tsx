import { TraceEvent } from '@oppenheimer/design-system-web';
import { CircleAlert, TriangleAlert } from '@oppenheimer/design-system-web/icons';
import { routineNeedsOwner } from '@oppenheimer/frontend-consumer';
import type { BotRoutineEvent } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { routineReasonText } from '../../lib/routine-event';

/**
 * A routine's activity the owner has to act on: a run that did not happen,
 * or a pause they did not make, its glyph amber or red, with why under it and `action` (Open routines)
 * beside it. Nothing else of a routine has a line: its run reads as the bot
 * writing to you (`isShownEvent`).
 */
export function RoutineEventLine({
  event,
  action,
}: {
  event: BotRoutineEvent;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  if (!routineNeedsOwner(event)) return null;
  const failed = event.activity === 'failed';
  return (
    <TraceEvent
      icon={failed ? <CircleAlert /> : <TriangleAlert />}
      tone={failed ? 'danger' : 'warning'}
      title={t(`bots.chat.event.${failed ? 'routineDidNotRun' : 'routinePaused'}`, {
        name: event.name,
      })}
      detail={routineReasonText(event.reason, t)}
      action={action}
    />
  );
}
