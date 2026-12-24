import {
  Button,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Prose,
} from '@oppenheimer/design-system-web';
import { Share } from '@oppenheimer/design-system-web/icons';
import { useBot, useSuspenseArtifact } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  Markdown,
  PageBar,
  PageFrame,
  RelativeTime,
  VisualPage,
} from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteArtifactDialog } from '../../dialogs/delete-artifact';
import { ArtifactPageMenu } from './artifact-page-menu';
import { ArtifactSharePanel } from './artifact-share-panel/artifact-share-panel';
import { downloadArtifact } from './lib/download-artifact';

/**
 * One artifact, filling the pane under its bar: the title, who published it
 * and when, Share (a popover: who has access, Only you or Anyone with the
 * link, Copy link), and a ⋯ with Download and Delete. An HTML page runs only in the visuals frame (its own
 * origin, sandboxed, the network closed); a Markdown page is drawn by the
 * console's renderer, which never renders raw HTML. Neither is ever put into
 * the console's own document as HTML.
 */
export function ArtifactPage({ artifactId }: { artifactId: string }) {
  const { t } = useTranslation();
  const { data: artifact, error } = useSuspenseArtifact(artifactId);
  // Read by id: the bot may be past the walk of every bot.
  // Named once read: `…` while it is on its way, and said when it failed (a refetch on focus asks again).
  const botRead = useBot(artifact.botId);
  const botName = botRead.data?.name ?? (botRead.isError ? t('common.botPicker.unread') : '…');
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageBar
        title={artifact.title}
        meta={
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <span className="truncate">
              {artifact.botId ? botName : t('artifacts.list.deletedBot')}
            </span>
            <span aria-hidden>·</span>
            <RelativeTime date={artifact.updatedAt}>
              {(when) =>
                when ? t('artifacts.page.updated', { when }) : t('artifacts.page.updatedNow')
              }
            </RelativeTime>
          </span>
        }
        actions={
          <>
            <Popover>
              <PopoverTrigger
                render={<Button variant={artifact.shareSlug ? 'secondary' : 'ghost'} size="sm" />}
              >
                <Share />
                {t('artifacts.page.share')}
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="max-h-[calc(100dvh-80px)] w-105 max-w-[calc(100vw-24px)] gap-0 p-0"
              >
                <ArtifactSharePanel artifact={artifact} Title={PopoverTitle} />
              </PopoverContent>
            </Popover>
            <ArtifactPageMenu
              onDownload={() => downloadArtifact(artifact)}
              onDelete={() => setDeleting(true)}
            />
          </>
        }
      />
      {error ? (
        <div className="px-4 pb-2">
          <ErrorAlert error={error} fallback={t('artifacts.page.failed')} />
        </div>
      ) : null}
      {artifact.format === 'html' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-3">
          <VisualPage html={artifact.content} title={artifact.title} />
          <p className="m-0 text-center text-xs text-fg-subtle">
            {t('artifacts.page.sandboxNote')}
          </p>
        </div>
      ) : (
        <PageFrame size="narrow">
          <Prose>
            <Markdown source={artifact.content} />
          </Prose>
        </PageFrame>
      )}
      {deleting ? (
        <DeleteArtifactDialog
          artifact={artifact}
          onDeleted={() => void navigate({ to: '/plan/artifacts' })}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </div>
  );
}
