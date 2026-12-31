import { Button, FileEditorToolbar } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { BOT_MEMORY_TIERS, type BotMemoryTier } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/**
 * What is done to the memory's lines: a new fact, and which part the line the
 * caret is in belongs to. A press leaves the caret in the line.
 */
export function BotMemoryToolbar({
  part = null,
  onAdd,
  onMove,
}: {
  /** The part of the line the caret is in, or was last; null before it was in any. */
  part?: BotMemoryTier | null;
  /** Absent while there is nothing to write in yet. */
  onAdd?: () => void;
  onMove?: (tier: BotMemoryTier) => void;
}) {
  const { t } = useTranslation();
  return (
    <FileEditorToolbar aria-label={t('bots.chat.file.memory.tools')}>
      <Button
        variant="ghost"
        size="sm"
        disabled={!onAdd}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onAdd}
      >
        <Plus />
        {t('bots.chat.file.memory.add')}
      </Button>
      <span aria-hidden className="mx-1.5 h-4.5 w-px bg-border max-md:hidden" />
      {BOT_MEMORY_TIERS.map((tier) => (
        <Button
          key={tier}
          variant={part === tier ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={part === tier}
          disabled={!part}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onMove?.(tier)}
        >
          {t(`bots.chat.file.memory.part.${tier}`)}
        </Button>
      ))}
    </FileEditorToolbar>
  );
}
