import { SettingsListRow, SettingsListRowOpen } from '@oppenheimer/design-system-web';
import { ChevronRight } from '@oppenheimer/design-system-web/icons';
import { fileSize, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import type { BotComputerEntryResponse } from '@oppenheimer/shared/schemas/bot-computer';

/** One file of the home: its path under its folder, its size and when it changed. The row opens it to read. */
export function BotComputerFileRow({
  file,
  folder,
  onOpen,
}: {
  file: BotComputerEntryResponse;
  folder: string;
  onOpen: () => void;
}) {
  const locale = useLocale();
  const name = folder ? file.path.slice(folder.length + 1) : file.path;
  return (
    <SettingsListRow
      meta={`${fileSize(file.bytes, locale)} · ${formatMediumDate(new Date(file.modifiedAt), locale)}`}
      actions={<ChevronRight aria-hidden className="size-4 text-fg-subtle" />}
    >
      <SettingsListRowOpen className="break-all font-mono" onClick={onOpen}>
        {name}
      </SettingsListRowOpen>
    </SettingsListRow>
  );
}
