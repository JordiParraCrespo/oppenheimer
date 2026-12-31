import { Button, FileEditorNote } from '@oppenheimer/design-system-web';
import { TriangleAlert } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import type { MemoryAnswer } from '../../lib/memory-draft';

/** A save refused because some of the same facts changed meanwhile, by the bot or from another tab: whose words stay is the person's to say. */
export function BotMemoryConflict({
  count,
  saving,
  settling,
  onKeepMine,
  onTakeNew,
}: {
  /** 0 until the facts are read again. */
  count: number;
  /** Another save is on its way, which an answer waits for. */
  saving: boolean;
  /** The answer that is on its way. */
  settling: MemoryAnswer | null;
  /** Absent while a line is too long to be saved. */
  onKeepMine?: () => void;
  onTakeNew: () => void;
}) {
  const { t } = useTranslation();
  const waits = saving || settling !== null;
  return (
    <FileEditorNote
      role="alert"
      icon={<TriangleAlert aria-hidden />}
      title={t('bots.chat.file.memory.notSaved')}
      action={
        <>
          <Button
            variant="secondary"
            size="sm"
            pending={settling === 'mine'}
            pendingLabel={t('bots.settings.instructions.saving')}
            disabled={waits || !onKeepMine}
            onClick={onKeepMine}
          >
            {t('bots.chat.file.memory.keepMine')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            pending={settling === 'new'}
            pendingLabel={t('bots.chat.file.memory.takingNew')}
            disabled={waits}
            onClick={onTakeNew}
          >
            {t('bots.chat.file.memory.takeNew')}
          </Button>
        </>
      }
      className="m-3 shrink-0"
    >
      {t('bots.chat.file.memory.conflict', { count })}
    </FileEditorNote>
  );
}
