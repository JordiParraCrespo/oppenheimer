import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** A save refused because the bot changed some of the same facts meanwhile: whose words stay is the person's to say. */
export function BotMemoryConflict({
  botName,
  count,
  onKeepMine,
  onTakeNew,
}: {
  botName: string;
  count: number;
  onKeepMine: () => void;
  onTakeNew: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ErrorAlert
      message={t('bots.chat.file.memory.conflict', { name: botName, count })}
      action={
        <span className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={onKeepMine}>
            {t('bots.chat.file.memory.keepMine')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onTakeNew}>
            {t('bots.chat.file.memory.takeNew')}
          </Button>
        </span>
      }
      className="m-3 shrink-0"
    />
  );
}
