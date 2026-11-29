import { cn, Skeleton } from '@oppenheimer/design-system-web';
import { Code2 } from '@oppenheimer/design-system-web/icons';
import { useDeploymentCapabilities, useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { useTranslation } from 'react-i18next';
import { useVisualFrame } from '../hooks/use-visual-frame';
import { VisualLinkDialog } from './visual-link-dialog';

/** The page's source, where the console does not run it. */
function PageSource({ html, reason }: { html: string; reason: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl border border-dashed border-border-default p-3.5">
      <p className="m-0 flex items-center gap-2 text-xs text-fg-muted">
        <Code2 aria-hidden className="size-3.5" />
        {reason}
      </p>
      <pre className="m-0 min-h-0 flex-1 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-fg">
        {html}
      </pre>
    </div>
  );
}

function VisualPageFrame({ html, title, url }: { html: string; title: string; url: string }) {
  const { t } = useTranslation();
  const { frame, state, error, link, closeLink } = useVisualFrame(html, 0, { page: true });

  if (state === 'failed')
    return <PageSource html={html} reason={t('common.visual.html.didNotLoad')} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="relative min-h-0 flex-1">
        {state === 'loading' ? <Skeleton className="absolute inset-0 rounded-xl" /> : null}
        <iframe
          ref={frame}
          src={url}
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className={cn(
            'absolute inset-0 block size-full border-0 bg-transparent transition-opacity duration-base ease-out',
            state === 'loading' ? 'opacity-0' : 'opacity-100',
          )}
        />
      </div>
      {error ? (
        <p role="status" className="m-0 font-mono text-[11px] text-danger">
          {t('common.visual.html.failedInside', { message: error })}
        </p>
      ) : null}
      <VisualLinkDialog link={link} onClose={closeLink} />
    </div>
  );
}

/**
 * A whole page of an agent's HTML (an artifact), filling the space it is
 * given and scrolling inside it. It runs exactly as a visual's `html` block
 * does: on the deployment's visuals origin, `sandbox="allow-scripts"`, the
 * network closed, links opened only once the reader says so. Where the
 * deployment has no visuals origin, or the workspace keeps `visual_html`
 * off, its source is shown instead, never run.
 */
export function VisualPage({
  html,
  title,
  runs = true,
}: {
  html: string;
  title: string;
  /** False where the page's own workspace keeps HTML off (a shared page read elsewhere): its source, never run. */
  runs?: boolean;
}) {
  const { t } = useTranslation();
  const enabled = useFeatureFlag('visual_html');
  const url = useDeploymentCapabilities({ select: (deployment) => deployment.visual_frame_url });
  if (url.isPending) {
    return (
      <>
        {/* A block stands in here: the frame's own space, filled by a page whose shape only it knows. */}
        <Skeleton className="min-h-0 flex-1 rounded-xl" />
      </>
    );
  }
  if (!enabled || !runs || !url.data)
    return <PageSource html={html} reason={t('common.visual.html.notRun')} />;
  // A new page is a new frame: the shell draws one page per load, so a replaced page must reload it.
  return <VisualPageFrame key={html} html={html} title={title} url={url.data} />;
}
