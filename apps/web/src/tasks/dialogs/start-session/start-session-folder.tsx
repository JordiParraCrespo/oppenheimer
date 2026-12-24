import { FolderSelect, rememberedFolder, rememberFolder } from '@oppenheimer/frontend-web';
import { compactPath, HOME, shortenPath } from '@oppenheimer/shared/sessions';
import { useState } from 'react';
import { StartSessionFolderBrowser } from './start-session-folder-browser';

/**
 * Start session's folder chip, New session's: a folder already on the host,
 * opened as it is. Null is the host's home, which the chip reads as `~`. The
 * host's folders are read only while the popup is open; the chip names the
 * folder `~/…` under the home this host last said.
 */
export function StartSessionFolder({
  hostId,
  value,
  onValueChange,
}: {
  hostId: string;
  /** The folder picked, absolute; null is the host's home. */
  value: string | null;
  onValueChange: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const home = rememberedFolder(hostId)?.home ?? null;

  return (
    <FolderSelect
      label={value ? compactPath(shortenPath(value, home)) : HOME}
      title={value ?? undefined}
      open={open}
      onOpenChange={setOpen}
      variant="tab"
    >
      <StartSessionFolderBrowser
        hostId={hostId}
        value={value}
        onUse={(path, hostHome) => {
          rememberFolder(hostId, { path, home: hostHome });
          onValueChange(path);
          setOpen(false);
        }}
      />
    </FolderSelect>
  );
}
