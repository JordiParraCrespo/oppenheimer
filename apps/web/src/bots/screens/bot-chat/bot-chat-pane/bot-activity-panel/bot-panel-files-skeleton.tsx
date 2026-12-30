import {
  ActivityPanelRow,
  KeepsakeCardGrid,
  KeepsakeCardSkeleton,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { BotPanelMemory } from './bot-panel-memory';

/** The covers and the rules' row before the files are read; the memory does not wait for them. */
export function BotPanelFilesSkeleton({ botId }: { botId: string }) {
  return (
    <div aria-busy className="flex flex-col gap-0.5">
      <KeepsakeCardGrid className="mb-2">
        <KeepsakeCardSkeleton />
        <BotPanelMemory botId={botId} />
      </KeepsakeCardGrid>
      <ActivityPanelRow
        opens
        icon={<FileText />}
        note={<Skeleton shape="sm" className="my-1 h-3 w-32" />}
      >
        {DOCUMENT_FILE.instructions}
      </ActivityPanelRow>
    </div>
  );
}
