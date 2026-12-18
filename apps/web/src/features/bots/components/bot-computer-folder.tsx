import { SettingsGroup, SettingsListRow } from '@oppenheimer/design-system-web';
import type { BotComputerFolder } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { BotComputerFileRow } from './bot-computer-file-row';

/** One top folder of the home and its files; the home's own files under Home. */
export function BotComputerFolderCard({
  folder,
  onOpen,
}: {
  folder: BotComputerFolder;
  onOpen: (path: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="m-0 px-1 font-mono text-sm text-fg-muted">
        {folder.name ? `${folder.name}/` : t('bots.settings.computer.homeFolder')}
      </h3>
      <SettingsGroup>
        {folder.files.length === 0 ? (
          <SettingsListRow>
            <span className="text-fg-muted">{t('bots.settings.computer.emptyFolder')}</span>
          </SettingsListRow>
        ) : (
          folder.files.map((file) => (
            <BotComputerFileRow
              key={file.path}
              file={file}
              folder={folder.name}
              onOpen={() => onOpen(file.path)}
            />
          ))
        )}
      </SettingsGroup>
    </section>
  );
}
