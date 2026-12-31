import { Button, FileEditorNote } from '@oppenheimer/design-system-web';
import { TriangleAlert } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/** A save refused because the bot changed some of the same facts meanwhile: whose words stay is the person's to say. */
export function BotMemoryConflict({
  botName,
  count,
  onKeepMine,
  onTakeNew,
}: {
  botName: string;
  /** 0 until the facts are read again. */
  count: number;
  onKeepMine: () => void;
  onTakeNew: () => void;
}) {
  const { t } = useTranslation();
  return (
    <FileEditorNote
      role="alert"
      icon={<TriangleAlert aria-hidden />}
      title={t('bots.chat.file.memory.notSaved')}
      action={
        <>
          <Button variant="secondary" size="sm" onClick={onKeepMine}>
            {t('bots.chat.file.memory.keepMine')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onTakeNew}>
            {t('bots.chat.file.memory.takeNew')}
          </Button>
        </>
      }
      className="m-3 shrink-0"
    >
      {t('bots.chat.file.memory.conflict', { name: botName, count })}
    </FileEditorNote>
  );
}
