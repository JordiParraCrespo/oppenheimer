import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { useMemoryCare } from './hooks/use-memory-care';

/** The memory's own items in its file's menu: learning, tidying, and forgetting it all. */
export function BotMemoryMenu({
  care,
  onClear,
}: {
  care: ReturnType<typeof useMemoryCare>;
  /** Absent while the bot keeps nothing of its own. */
  onClear?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuCheckboxItem checked={care.learning} onCheckedChange={care.setLearning}>
        {t('bots.settings.memory.learn')}
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={care.tidying || !care.tidy} onClick={care.tidy}>
        {t(care.tidying ? 'bots.settings.memory.dream.tidying' : 'bots.chat.file.memory.tidy')}
      </DropdownMenuItem>
      {care.undoTidy ? (
        <DropdownMenuItem onClick={care.undoTidy}>
          {t('bots.chat.file.memory.undoTidy')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" disabled={!onClear} onClick={onClear}>
        {t('bots.chat.file.memory.clear')}
      </DropdownMenuItem>
    </>
  );
}
