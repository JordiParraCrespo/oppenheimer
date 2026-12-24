import { useHostFolderPicker } from '@oppenheimer/frontend-consumer/react';
import { HostFolderBrowser, rememberedFolder } from '@oppenheimer/frontend-web';
import { folderInput, HOME, shortenPath } from '@oppenheimer/shared/sessions';

/**
 * Start session's folder popup: the host's folders through its runner
 * (`useHostFolderPicker`), opening on the folder picked, else home. Mounted
 * only while the popup is open, so a closed chip asks the host nothing.
 */
export function StartSessionFolderBrowser({
  hostId,
  value,
  onUse,
}: {
  hostId: string;
  value: string | null;
  onUse: (path: string, home: string | null) => void;
}) {
  const rememberedHome = rememberedFolder(hostId)?.home ?? null;
  const picker = useHostFolderPicker(hostId, {
    start: value ? folderInput(shortenPath(value, rememberedHome)) : HOME,
    rememberedHome,
  });

  return <HostFolderBrowser picker={picker} onUse={onUse} />;
}
