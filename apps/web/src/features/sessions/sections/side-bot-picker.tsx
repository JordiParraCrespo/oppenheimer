import { BotAvatar, Button, SearchList } from '@oppenheimer/design-system-web';
import { useBotPicker } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';

/**
 * The launcher's Bot pane: the workspace's bots in the Employees order, the
 * first ones and then those whose name holds what is typed, asked of the API.
 * Picking one opens its chat beside the session.
 */
export function SideBotPicker({ onPick }: { onPick: (botId: string) => void }) {
  const { t } = useTranslation();
  const picker = useBotPicker();
  const options = picker.items.map((bot) => ({
    value: bot.id,
    label: bot.name,
    description: bot.description || undefined,
    leading: <BotAvatar option={{ initials: bot.initials }} size={16} face={bot.face} />,
  }));

  return (
    <SearchList
      aria-label={t('sessions.side.launcher.bots')}
      options={options}
      value={null}
      onPick={(option) => onPick(option.value)}
      onQueryChange={picker.search}
      loading={picker.loading}
      loadingText={t('common.botPicker.loading')}
      more={picker.more > 0 ? t('common.botPicker.more', { count: picker.more }) : undefined}
      failed={
        picker.failed ? (
          <>
            {t('common.botPicker.failed')}
            <Button size="sm" variant="outline" onClick={picker.retry}>
              {t('common.retry')}
            </Button>
          </>
        ) : undefined
      }
      searchPlaceholder={t('sessions.side.launcher.searchBots')}
      emptyText={(query) =>
        query ? t('sessions.side.launcher.noMatch', { query }) : t('sessions.side.launcher.noBots')
      }
      rows={10}
    />
  );
}
