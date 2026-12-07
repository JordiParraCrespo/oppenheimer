import { PageHeader, PageHeaderRow } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { getRouteApi } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArtifactGallerySkeleton } from '../components/artifact-gallery-skeleton';
import type { ArtifactsSearch } from '../lib/artifacts-search';
import { ArtifactGallery } from '../sections/artifact-gallery';

const artifactsRoute = getRouteApi('/_authenticated/plan/artifacts');

/**
 * Artifacts: the pages the workspace's bots published, as a gallery of cards.
 * The filters live in the address, written in place, since a filter is not a
 * page to go Back to.
 */
export function ArtifactsScreen() {
  const { t } = useTranslation();
  const search = artifactsRoute.useSearch();
  const navigate = artifactsRoute.useNavigate();
  const setSearch = (next: Partial<ArtifactsSearch>) =>
    navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });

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
          <ArtifactGallery search={search} onSearchChange={setSearch} />
        </QueryState.Data>
      </QueryState>
    </div>
  );
}
