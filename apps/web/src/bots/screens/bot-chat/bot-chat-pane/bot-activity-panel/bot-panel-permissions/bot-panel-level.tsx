import {
  ActivityPanelSection,
  ActivityPanelText,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBotOptimistically } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_PERMISSIONS, type BotPermission } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/** How far the bot goes without asking, and what the level picked means: the composer's choice too. */
export function BotPanelLevel({ bot }: { bot: BotEntity }) {
  const { t } = useTranslation();
  const update = useUpdateBotOptimistically();

  return (
    <ActivityPanelSection label={t('bots.chat.permission.label')}>
      <SegmentedControl
        size="md"
        tone="strong"
        className="mx-1 w-auto"
        aria-label={t('bots.chat.permission.label')}
        value={bot.permission}
        onValueChange={(next) =>
          update.mutate({ id: bot.id, input: { permission: next as BotPermission } })
        }
      >
        {BOT_PERMISSIONS.map((level) => (
          <SegmentedControlItem key={level} value={level} className="flex-1 justify-center">
            {t(`bots.chat.panel.levels.${level}`)}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <ActivityPanelText className="mt-1.5">
        {t(`bots.chat.permission.${bot.permission}.description`)}
      </ActivityPanelText>
      <ErrorAlert
        error={update.error}
        fallback={t('bots.chat.saveFailed')}
        onDismiss={() => update.reset()}
      />
    </ActivityPanelSection>
  );
}
