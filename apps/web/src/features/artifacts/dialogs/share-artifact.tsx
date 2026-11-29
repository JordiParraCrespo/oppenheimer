import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  useCopy,
} from '@oppenheimer/design-system-web';
import { Copy, ExternalLink } from '@oppenheimer/design-system-web/icons';
import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useShareArtifact, useUnshareArtifact } from '@oppenheimer/frontend-consumer/react';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { ErrorAlert, notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { artifactShareUrl } from '../lib/artifact-share-url';

/**
 * Share a page by public link, or stop sharing it. Not shared, it says who
 * can read it and creates the link on the person's click, never on opening;
 * shared, it shows the link to copy or open, and Stop sharing, which closes
 * it at once. The link is read from the page the API answered, so it is
 * always the one that works.
 */
export function ShareArtifactDialog({
  artifact,
  onClose,
}: {
  artifact: Pick<ArtifactSummary, 'id' | 'title' | 'shareSlug'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const sharingOn = useFeatureFlag('artifact_sharing');
  const share = useShareArtifact();
  const unshare = useUnshareArtifact();
  const url = artifact.shareSlug ? artifactShareUrl(artifact.shareSlug) : '';
  const { copy } = useCopy(url);

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('artifacts.page.shareTitle', { title: artifact.title })}</DialogTitle>
          <DialogDescription>{t('artifacts.page.shareBody')}</DialogDescription>
        </DialogHeader>
        {share.error || unshare.error || artifact.shareSlug || !sharingOn ? (
          <DialogBody className="flex flex-col gap-3">
            {share.error ? (
              <ErrorAlert error={share.error} fallback={t('artifacts.page.shareFailed')} />
            ) : null}
            {unshare.error ? (
              <ErrorAlert error={unshare.error} fallback={t('artifacts.page.shareStopFailed')} />
            ) : null}
            {artifact.shareSlug ? (
              <Field>
                <FieldLabel htmlFor="artifact-share-link">
                  {t('artifacts.page.shareLink')}
                </FieldLabel>
                <div className="flex items-center gap-2">
                  <Input
                    id="artifact-share-link"
                    readOnly
                    value={url}
                    onFocus={(event) => event.currentTarget.select()}
                    className="min-w-0 flex-1 font-mono text-xs"
                  />
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void copy().then(() => notifySuccess('artifactLinkCopied'));
                    }}
                  >
                    <Copy />
                    {t('artifacts.page.shareCopy')}
                  </Button>
                  <Button
                    variant="ghost"
                    render={<a href={url} target="_blank" rel="noopener noreferrer" />}
                  >
                    <ExternalLink />
                    {t('artifacts.page.shareOpen')}
                  </Button>
                </div>
              </Field>
            ) : !sharingOn ? (
              <p className="m-0 text-sm text-fg-muted">{t('artifacts.page.shareOff')}</p>
            ) : null}
          </DialogBody>
        ) : null}
        <DialogFooter>
          {artifact.shareSlug ? (
            <Button
              variant="ghost"
              pending={unshare.isPending}
              pendingLabel={t('artifacts.page.shareStopping')}
              onClick={() => unshare.mutate(artifact.id)}
            >
              {t('artifacts.page.shareStop')}
            </Button>
          ) : (
            <Button
              disabled={!sharingOn}
              pending={share.isPending}
              pendingLabel={t('artifacts.page.shareCreating')}
              onClick={() => share.mutate(artifact.id)}
            >
              {t('artifacts.page.shareCreate')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
