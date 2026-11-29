import { Button } from '@oppenheimer/design-system-web';
import { Download } from '@oppenheimer/design-system-web/icons';
import type { ArtifactEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/** A file name from the page's title: letters, digits and dashes, never empty. */
function fileName(artifact: Pick<ArtifactEntity, 'title' | 'format'>): string {
  const base =
    artifact.title
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'artifact';
  return `${base}.${artifact.format === 'html' ? 'html' : 'md'}`;
}

/**
 * Download: the page as the bot wrote it, `.html` or `.md`, saved by the
 * browser and never opened here. The file is the same untrusted page; what
 * the reader does with it on their machine is theirs.
 */
export function ArtifactDownloadButton({
  artifact,
}: {
  artifact: Pick<ArtifactEntity, 'title' | 'format' | 'content'>;
}) {
  const { t } = useTranslation();
  const download = () => {
    const type = artifact.format === 'html' ? 'text/html' : 'text/markdown';
    const href = URL.createObjectURL(
      new Blob([artifact.content], { type: `${type};charset=utf-8` }),
    );
    const link = document.createElement('a');
    link.href = href;
    link.download = fileName(artifact);
    link.rel = 'noopener';
    link.click();
    URL.revokeObjectURL(href);
  };
  return (
    <Button variant="ghost" size="sm" onClick={download}>
      <Download />
      {t('artifacts.page.download')}
    </Button>
  );
}
