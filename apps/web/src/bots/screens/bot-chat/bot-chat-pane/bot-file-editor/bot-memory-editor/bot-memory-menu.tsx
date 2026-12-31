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
  unsaved,
  onClear,
}: {
  care: ReturnType<typeof useMemoryCare>;
  /** There are lines to save: a tidy would change the facts under them. */
  unsaved: boolean;
  /** Absent while the bot keeps nothing of its own. */
  onClear?: () => void;
}) {
  const { t } = useTranslation();
  const busy = unsaved || care.doing !== null;
  return (
    <>
      <DropdownMenuCheckboxItem checked={care.learning} onCheckedChange={care.setLearning}>
        {t('bots.settings.memory.learn')}
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={busy || !care.tidy} onClick={care.tidy}>
        {care.doing ??
          t(unsaved ? 'bots.chat.file.memory.tidyOnceSaved' : 'bots.chat.file.memory.tidy')}
      </DropdownMenuItem>
      {care.undoTidy ? (
        <DropdownMenuItem disabled={busy} onClick={care.undoTidy}>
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
