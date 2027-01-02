import { ActivityPanelRow, KeepsakeCardSkeleton, Skeleton } from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import { DOCUMENT_FILE } from '../../../../lib/document-files';

/** The soul's cover and the rules' row, where `BotPanelFiles` puts them, before the files are read. */
export function BotPanelFilesSkeleton() {
  return (
    <>
      <KeepsakeCardSkeleton aria-busy />
      <div aria-busy className="order-last col-span-full">
        <ActivityPanelRow
          opens
          icon={<FileText />}
          note={<Skeleton shape="sm" className="my-1 h-3 w-32" />}
        >
          {DOCUMENT_FILE.instructions}
        </ActivityPanelRow>
      </div>
    </>
  );
}
