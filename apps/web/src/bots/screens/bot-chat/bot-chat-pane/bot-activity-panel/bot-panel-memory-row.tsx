import { ActivityPanelRow } from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { MEMORY_FILE } from '../../../../lib/document-files';

/** The way to what the bot remembers, whether or not it could be counted. */
export function BotPanelMemoryRow({ botId, note }: { botId: string; note?: ReactNode }) {
  return (
    <ActivityPanelRow
      opens
      icon={<FileText />}
      note={note}
      render={<Link to="/bots/$botId/settings/memory" params={{ botId }} />}
    >
      {MEMORY_FILE}
    </ActivityPanelRow>
  );
}
