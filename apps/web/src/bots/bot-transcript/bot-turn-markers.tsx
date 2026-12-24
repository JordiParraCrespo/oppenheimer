import { ChatMarker, TranscriptDivider } from '@oppenheimer/design-system-web';
import { Cpu } from '@oppenheimer/design-system-web/icons';
import type { BotTurnEntity } from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import { botModelOf } from '@oppenheimer/shared/schemas/bot';
import { Trans } from 'react-i18next';

/** What stands before a turn (`markersBefore`): the day where it changes, the model where it switches. */
export function BotTurnMarkers({ day, model }: { day: Date | null; model: BotTurnEntity | null }) {
  const locale = useLocale();
  return (
    <>
      {day ? (
        <TranscriptDivider>
          {dateFormatter(locale, { dateStyle: 'medium' }).format(day)}
        </TranscriptDivider>
      ) : null}
      {model ? (
        <ChatMarker icon={<Cpu aria-hidden />}>
          <Trans
            i18nKey="bots.chat.switchedModel"
            values={{ model: botModelOf(model.provider, model.model)?.label ?? model.model }}
            components={{ model: <strong /> }}
          />
        </ChatMarker>
      ) : null}
    </>
  );
}
