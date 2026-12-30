import { Button, useCopy } from '@oppenheimer/design-system-web';
import { CheckIcon, LinkIcon, LockIcon } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/** The button's icon and words: who the address opens for, or that it was just copied. */
const LINK_STATES = {
  copied: { icon: <CheckIcon />, labelKey: 'artifacts.share.copied' },
  public: { icon: <LinkIcon />, labelKey: 'artifacts.share.copyLink' },
  private: { icon: <LockIcon />, labelKey: 'artifacts.share.copyPrivateLink' },
} as const;

/**
 * Copy link, at the foot of Share: the public address while the page is
 * shared, its own console address while it is not, which opens only for the
 * person signed in. The address is the button's title, so it can be read
 * before it is copied.
 */
export function ArtifactCopyLink({ url, isPublic }: { url: string; isPublic: boolean }) {
  const { t } = useTranslation();
  const { copied, copy } = useCopy(url);
  const audience = isPublic ? 'public' : 'private';
  const { icon, labelKey } = LINK_STATES[copied ? 'copied' : audience];
  return (
    <Button type="button" variant="secondary" size="sm" title={url} onClick={copy}>
      {icon}
      {t(labelKey)}
    </Button>
  );
}
