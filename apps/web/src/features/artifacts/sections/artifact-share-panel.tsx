import {
  AccessList,
  AccessRow,
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Separator,
} from '@oppenheimer/design-system-web';
import { ChevronDownIcon, GlobeIcon, LockIcon } from '@oppenheimer/design-system-web/icons';
import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useShareArtifact, useUnshareArtifact } from '@oppenheimer/frontend-consumer/react';
import { useFeatureFlag, useProfile } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArtifactCopyLink } from '../components/artifact-copy-link';
import { artifactPageUrl, artifactShareUrl } from '../lib/artifact-share-url';

type Access = 'private' | 'link';

/**
 * Share, in the popover off the page's Share button: who has access (the
 * person, as owner), then General access as a quiet menu, Only you or
 * Anyone with the link, which opens or closes the public link the moment it
 * is picked, and at the foot what the link does and Copy link. Copying a
 * private page's link gives its console address, which opens only for the
 * person signed in; a shared page's, its public `/a/<slug>`.
 */
export function ArtifactSharePanel({
  artifact,
  Title,
}: {
  artifact: Pick<ArtifactSummary, 'id' | 'title' | 'shareSlug'>;
  /** The surface's own title, so it names the popover it is in. */
  Title: ComponentType<{ className?: string; children: ReactNode }>;
}) {
  const { t } = useTranslation();
  const sharingOn = useFeatureFlag('artifact_sharing');
  const { data: me } = useProfile();
  const share = useShareArtifact();
  const unshare = useUnshareArtifact();
  const access: Access = artifact.shareSlug ? 'link' : 'private';
  const busy = share.isPending || unshare.isPending;
  const url = artifact.shareSlug
    ? artifactShareUrl(artifact.shareSlug)
    : artifactPageUrl(artifact.id);
  const name = me ? `${me.firstName} ${me.lastName}`.trim() || me.email : '';

  const pick = (next: Access) => {
    if (next === access) return;
    if (next === 'link') share.mutate(artifact.id);
    else unshare.mutate(artifact.id);
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="px-4 pt-3.5 pb-3 pr-11">
        <Title className="truncate text-[14px] font-medium">{artifact.title}</Title>
      </div>
      <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto px-4 pb-3.5">
        <ErrorAlert error={share.error} fallback={t('artifacts.share.failed')} />
        <ErrorAlert error={unshare.error} fallback={t('artifacts.share.stopFailed')} />
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-fg-subtle">
            {t('artifacts.share.peopleWithAccess')}
          </span>
          <AccessList aria-label={t('artifacts.share.peopleWithAccess')}>
            <AccessRow
              avatar={
                <Avatar size="sm" variant="accent">
                  {(name || '?').slice(0, 1)}
                </Avatar>
              }
              name={name ? t('artifacts.share.you', { name }) : t('artifacts.share.youAlone')}
              sub={me?.email}
              role={t('artifacts.share.owner')}
            />
          </AccessList>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-fg-subtle">{t('artifacts.share.generalAccess')}</span>
          <div className="flex min-h-10 items-center gap-2.5">
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-hover-surface text-fg-muted [&_svg]:size-3.5"
            >
              {access === 'link' ? <GlobeIcon /> : <LockIcon />}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy || (!sharingOn && access === 'private')}
                    aria-label={t('artifacts.share.generalAccess')}
                    className="-ml-1.5 gap-1 text-fg"
                  />
                }
              >
                {t(`artifacts.share.access.${access}.label`)}
                <ChevronDownIcon className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[288px]">
                <DropdownMenuRadioGroup
                  value={access}
                  onValueChange={(next) => pick(next as Access)}
                >
                  <DropdownMenuRadioItem
                    value="private"
                    icon={<LockIcon />}
                    description={t('artifacts.share.access.private.hint')}
                    density="compact"
                    closeOnClick
                  >
                    {t('artifacts.share.access.private.label')}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem
                    value="link"
                    icon={<GlobeIcon />}
                    description={
                      sharingOn
                        ? t('artifacts.share.access.link.hint')
                        : t('artifacts.share.sharingOff')
                    }
                    disabled={!sharingOn}
                    density="compact"
                    closeOnClick
                  >
                    {t('artifacts.share.access.link.label')}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <Separator />
      <div className="flex min-h-12 items-center gap-2 px-4 py-2.5">
        <span className="min-w-0 flex-1 text-[12px] text-fg-subtle">
          {t(`artifacts.share.access.${access}.footer`)}
        </span>
        <ArtifactCopyLink url={url} isPublic={access === 'link'} />
      </div>
    </div>
  );
}
