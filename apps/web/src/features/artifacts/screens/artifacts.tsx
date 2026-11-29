import { PageHeader, PageHeaderRow } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ArtifactGallerySkeleton } from '../components/artifact-gallery-skeleton';
import { ArtifactGallery } from '../sections/artifact-gallery';

/** Artifacts: the pages the workspace's bots published, as a gallery of cards. */
export function ArtifactsScreen() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderRow size="display" title={t('artifacts.title')} />
        <p className="m-0 max-w-[60ch] text-sm text-fg-muted">{t('artifacts.description')}</p>
      </PageHeader>
      <QueryState>
        <QueryState.Pending>
          <ArtifactGallerySkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('artifacts.list.failed')} />
        <QueryState.Data>
          <ArtifactGallery />
        </QueryState.Data>
      </QueryState>
    </div>
  );
}
