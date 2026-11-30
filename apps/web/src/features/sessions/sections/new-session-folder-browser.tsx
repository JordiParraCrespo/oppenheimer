import { useHostFolderPicker } from '@oppenheimer/frontend-consumer/react';
import { HostFolderBrowser, rememberedFolder } from '@oppenheimer/frontend-web';
import { folderInput, HOME, shortenPath } from '@oppenheimer/shared/sessions';

/**
 * The folder chip's open popup: the host's folders, read through its runner
 * (`useHostFolderPicker`), opening on the folder the draft holds. Mounted only
 * while the popup is open with a host picked, so a closed chip asks the host
 * nothing.
 */
export function NewSessionFolderBrowser({
  hostId,
  value,
  onUse,
}: {
  hostId: string;
  /** The folder the draft holds, where the picker opens. */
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
