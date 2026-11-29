import { Button, Prose } from '@oppenheimer/design-system-web';
import { Link2, Trash2 } from '@oppenheimer/design-system-web/icons';
import { useBots, useSuspenseArtifact } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  Markdown,
  PageBar,
  PageFrame,
  RelativeTime,
  VisualPage,
} from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteArtifactDialog } from '../dialogs/delete-artifact';
import { ShareArtifactDialog } from '../dialogs/share-artifact';

/**
 * One artifact, filling the pane under its bar: the title, who published it
 * and when, and Delete. An HTML page runs only in the visuals frame (its own
 * origin, sandboxed, the network closed); a Markdown page is drawn by the
 * console's renderer, which never renders raw HTML. Neither is ever put into
 * the console's own document as HTML.
 */
export function ArtifactPage({ artifactId }: { artifactId: string }) {
  const { t } = useTranslation();
  const { data: artifact, error } = useSuspenseArtifact(artifactId);
  const { data: botName } = useBots({
    select: (bots) => bots.find((bot) => bot.id === artifact.botId)?.name,
  });
  const [open, setOpen] = useState<'share' | 'delete' | null>(null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageBar
        title={artifact.title}
        meta={
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <span className="truncate">
              {artifact.botId ? (botName ?? '') : t('artifacts.list.deletedBot')}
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
            <Button
              variant={artifact.shareSlug ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setOpen('share')}
            >
              <Link2 />
              {artifact.shareSlug ? t('artifacts.list.shared') : t('artifacts.page.share')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setOpen('delete')}>
              <Trash2 />
              {t('artifacts.page.delete')}
            </Button>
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
      {open === 'share' ? (
        <ShareArtifactDialog artifact={artifact} onClose={() => setOpen(null)} />
      ) : null}
      {open === 'delete' ? (
        <DeleteArtifactDialog artifact={artifact} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  );
}
