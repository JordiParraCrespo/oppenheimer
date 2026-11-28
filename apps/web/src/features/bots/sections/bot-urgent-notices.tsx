import {
  SegmentedControl,
  SegmentedControlItem,
  SettingsGroup,
  SettingsRow,
} from '@oppenheimer/design-system-web';
import { useSuspenseBot, useUpdateBot } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_URGENT_CHANNELS, type BotUrgentChannel } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/** The picker's value for the Inbox alone; every other value is a channel. */
const INBOX = 'inbox';

/**
 * Urgent notices: where a line the bot marks urgent also goes, beside the
 * Inbox, in the owner's own chat on one channel (bots.md, `notify`). It
 * applies when picked; a channel this bot does not answer the owner on sends
 * nothing, which the hint says.
 */
export function BotUrgentNotices({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: bot, error } = useSuspenseBot(botId);
  const update = useUpdateBot();
  const current =
    update.isPending && update.variables.input.urgentNoticesTo !== undefined
      ? update.variables.input.urgentNoticesTo
      : bot.urgentNoticesTo;

  return (
    <div className="flex flex-col gap-2">
      <ErrorAlert error={error} fallback={t('bots.settings.loadFailed')} />
      <SettingsGroup>
        <SettingsRow
          label={t('bots.settings.gateways.urgent.label')}
          hint={t('bots.settings.gateways.urgent.hint')}
        >
          <SegmentedControl
            aria-label={t('bots.settings.gateways.urgent.label')}
            value={current ?? INBOX}
            onValueChange={(value) =>
              update.mutate({ id: bot.id, input: { urgentNoticesTo: channelOf(value) } })
            }
          >
            <SegmentedControlItem value={INBOX}>
              {t('bots.settings.gateways.urgent.inbox')}
            </SegmentedControlItem>
            {BOT_URGENT_CHANNELS.map((channel) => (
              <SegmentedControlItem key={channel} value={channel}>
                {t(`bots.settings.gateways.urgent.${channel}`)}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </SettingsRow>
      </SettingsGroup>
      <ErrorAlert
        error={update.error}
        fallback={t('bots.settings.gateways.urgent.failed')}
        onDismiss={() => update.reset()}
      />
    </div>
  );
}

/** A picked value as the channel it names; the Inbox, or anything else, as none. */
function channelOf(value: string): BotUrgentChannel | null {
  return BOT_URGENT_CHANNELS.find((channel) => channel === value) ?? null;
}
