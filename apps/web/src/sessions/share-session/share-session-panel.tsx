import { Badge, Button, Separator } from '@oppenheimer/design-system-web';
import { useSuspenseSessionShare } from '@oppenheimer/frontend-consumer/react';
import { useProfile } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { sharedWith, shareUrl } from '../lib/share-session';
import { useShareSessionPanel } from './hooks/use-share-session-panel';
import { ShareAccessList } from './share-access-list';
import { ShareInvite } from './share-invite';
import { ShareLinkCopy } from './share-link-copy';
import { ShareSettingMenus } from './share-setting-menus';
import { ShareWriteWarning } from './share-write-warning';

/**
 * Share, in the popover off the session bar's Share button or the dialog a
 * session row's menu opens: one panel, whatever the session's share.
 *
 * Invite people by email on the first line. Under it, who has access
 * (`ShareAccessList`), then the three settings (`ShareSettingMenus`). Write
 * access is a shell on the host as the sharer, so picking it
 * asks to be understood first. The foot copies the link and stops sharing.
 * What each pick does is `useShareSessionPanel`'s; this draws it.
 *
 * Read under Suspense, in `ShareSession`'s `QueryState.Data`; a refetch that
 * fails keeps the panel and says so above it.
 */
export function ShareSessionPanel({
  sessionId,
  Title,
}: {
  sessionId: string;
  /** The surface's own title, so it names the popover or the dialog it is in. */
  Title: ComponentType<{ className?: string; children: ReactNode }>;
}) {
  const { t } = useTranslation();
  const me = useProfile().data?.id;
  const { session, share, hosts, error } = useSuspenseSessionShare(sessionId);
  const panel = useShareSessionPanel(sessionId, share);
  const { shown, access, asked, busy } = panel;
  const host = hosts.find((row) => row.id === session.hostId)?.name ?? t('sessions.share.thisHost');

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-col gap-0.5 px-4 pt-3.5 pb-3">
        <div className="flex items-center gap-2">
          <Title className="text-[14px] font-medium">{t('sessions.share.title')}</Title>
          {share ? <Badge variant="active">{t('sessions.share.live')}</Badge> : null}
        </div>
        <p className="truncate text-[12px] text-fg-subtle">
          <span className="font-mono">{session.name}</span> · {t('sessions.share.on', { host })}
        </p>
      </div>
      <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto px-4 pb-3.5">
        <ErrorAlert error={error} fallback={t('sessions.share.loadFailed')} />
        <ErrorAlert
          error={panel.writeError}
          fallback={share ? t('sessions.share.updateFailed') : t('sessions.share.failed')}
        />
        {share || shown.audience === 'people' ? (
          <ShareInvite
            listed={share?.people ?? []}
            busy={busy}
            inviting={panel.inviting}
            ready={Boolean(share) || access !== 'write' || panel.ack}
            writeHost={share?.access === 'write' ? host : null}
            linkShared={share?.audience === 'link'}
            onInvite={panel.invite}
          />
        ) : null}
        {share ? (
          <ShareAccessList
            share={share}
            me={me}
            busy={busy}
            onRemove={panel.remove}
            onStop={panel.stopSharing}
          />
        ) : null}
        <ShareSettingMenus share={share} panel={panel} />
        {panel.writing ? (
          <ShareWriteWarning
            who={sharedWith(share, t)}
            host={host}
            ack={panel.ack}
            onAck={panel.setAck}
          >
            {asked ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={panel.giving}
                  onClick={panel.cancelWrite}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={!panel.ack}
                  pending={panel.giving}
                  pendingLabel={t('sessions.share.submitting')}
                  onClick={() => share && panel.giveWrite(share, asked)}
                >
                  {t('sessions.share.submit.write')}
                </Button>
              </>
            ) : null}
          </ShareWriteWarning>
        ) : null}
      </div>
      <Separator />
      <div className="flex min-h-12 items-center gap-2 px-4 py-2.5">
        {share ? (
          <>
            <ShareLinkCopy url={shareUrl(window.location.origin, share.slug)} />
            <span className="flex-1" />
            <Button
              type="button"
              variant="destructive-ghost"
              size="sm"
              pending={panel.stopping}
              pendingLabel={t('sessions.share.stopping')}
              disabled={busy && !panel.stopping}
              onClick={panel.stopSharing}
            >
              {t('sessions.share.stop')}
            </Button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 text-[12px] text-fg-subtle">
              {t('sessions.share.notShared')}
            </span>
            {shown.audience === 'link' ? (
              <Button
                type="button"
                size="sm"
                pending={panel.giving}
                pendingLabel={t('sessions.share.submitting')}
                onClick={panel.createLink}
              >
                {t('sessions.share.submit.link')}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
