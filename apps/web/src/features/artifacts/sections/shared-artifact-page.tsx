import { Prose } from '@oppenheimer/design-system-web';
import { useSuspenseSharedArtifact } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, Markdown, PageFrame, VisualPage } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { SharedArtifactFrame } from '../components/shared-artifact-frame';

/**
 * What a public link opens: the page under a bar naming it and where it came
 * from. Drawn exactly as the owner sees it, with the same isolation: HTML
 * only in the sandboxed visuals frame with the network closed, Markdown
 * through the console's renderer. Nothing of the workspace is shown.
 */
export function SharedArtifactPage({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const { data: artifact, error } = useSuspenseSharedArtifact(slug);

  return (
    <SharedArtifactFrame
      title={artifact.title}
      meta={<span className="truncate">{t('artifacts.shared.byline')}</span>}
    >
      {error ? (
        <div className="px-3 pt-3">
          <ErrorAlert error={error} fallback={t('artifacts.shared.notFound')} />
        </div>
      ) : null}
      {artifact.format === 'html' ? (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <VisualPage html={artifact.content} title={artifact.title} runs={artifact.runsHtml} />
        </div>
      ) : (
        <PageFrame size="narrow">
          <Prose>
            <Markdown source={artifact.content} />
          </Prose>
        </PageFrame>
      )}
    </SharedArtifactFrame>
  );
}
