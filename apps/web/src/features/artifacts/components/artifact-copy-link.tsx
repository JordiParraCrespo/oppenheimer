import { Button, useCopy } from '@oppenheimer/design-system-web';
import { CheckIcon, LinkIcon, LockIcon } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * Copy link, at the foot of Share: the public address while the page is
 * shared, its own console address while it is not, which opens only for the
 * person signed in. The address is the button's title, so it can be read
 * before it is copied.
 */
export function ArtifactCopyLink({ url, isPublic }: { url: string; isPublic: boolean }) {
  const { t } = useTranslation();
  const { copied, copy } = useCopy(url);
  return (
    <Button type="button" variant="secondary" size="sm" title={url} onClick={copy}>
      {copied ? <CheckIcon /> : isPublic ? <LinkIcon /> : <LockIcon />}
      {copied
        ? t('artifacts.share.copied')
        : isPublic
          ? t('artifacts.share.copyLink')
          : t('artifacts.share.copyPrivateLink')}
    </Button>
  );
}
