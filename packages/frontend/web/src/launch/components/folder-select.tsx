import {
  ChipSelectPopup,
  ChipSelectTrigger,
  type ChipSelectTriggerVariant,
  Popover,
  PopoverTrigger,
} from '@oppenheimer/design-system-web';
import { Folder, FolderOpen } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The folder chip of New session: the path it is given, in mono and capped so
 * the composer's four scope chips keep to one line (the cap is the chip's, so
 * the path stays an inline run on the line its icon sits on), and a popup whose body the
 * section above draws (`FolderBrowser`) — so the listing is read only while
 * the popup is open. Props in, open state out.
 */
export function FolderSelect({
  label,
  title,
  open,
  onOpenChange,
  variant,
  children,
}: {
  /** The picked folder as shown, or null for none yet. */
  label: string | null;
  /** The whole path, for the pointer. */
  title?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant?: ChipSelectTriggerVariant;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <ChipSelectTrigger
            icon={open ? <FolderOpen /> : <Folder />}
            open={open}
            variant={variant}
            placeholder={t('common.launch.folder.placeholder')}
            aria-label={t('common.launch.folder.label')}
            title={title}
            className="max-w-40"
          >
            {label ? <span className="font-mono text-xs">{label}</span> : null}
          </ChipSelectTrigger>
        }
      />
      <ChipSelectPopup width={348} maxHeight={420} className="overflow-y-hidden">
        {children}
      </ChipSelectPopup>
    </Popover>
  );
}
