import { ActivityPanelRow, Skeleton } from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import { BOT_DOCUMENT_NAMES } from '@oppenheimer/shared/schemas/bot';
import { DOCUMENT_FILE } from '../../../../lib/document-files';

/** The files' rows before their revisions are known. */
export function BotPanelFilesSkeleton() {
  return (
    <div aria-busy className="flex flex-col">
      {BOT_DOCUMENT_NAMES.map((name) => (
        <ActivityPanelRow
          key={name}
          opens
          icon={<FileText />}
          note={<Skeleton shape="sm" className="my-1 h-3 w-32" />}
        >
          {DOCUMENT_FILE[name]}
        </ActivityPanelRow>
      ))}
    </div>
  );
}
