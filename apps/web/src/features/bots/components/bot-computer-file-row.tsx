import { Link, SettingsListRow } from '@oppenheimer/design-system-web';
import { fileSize, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import type { BotComputerEntryResponse } from '@oppenheimer/shared/schemas/bot-computer';

/** One file of the home: its path under its folder, opening it to read; its size and when it changed. */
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
    >
      <Link
        muted
        className="break-all text-left"
        render={<button type="button" />}
        onClick={onOpen}
      >
        <span className="font-mono">{name}</span>
      </Link>
    </SettingsListRow>
  );
}
