import {
  ClockIcon,
  EyeIcon,
  GlobeIcon,
  LockIcon,
  TerminalIcon,
} from '@oppenheimer/design-system-web/icons';
import type { SessionShare } from '@oppenheimer/frontend-consumer';
import type {
  SessionShareAccess,
  SessionShareAudience,
} from '@oppenheimer/shared/schemas/session-share';
import { useTranslation } from 'react-i18next';
import {
  lifetimeAllowed,
  SHARE_LIFETIME_CHOICES,
  type ShareLifetimeChoice,
} from '../lib/share-session';
import type { useShareSessionPanel } from './hooks/use-share-session-panel';
import { ShareMenuSelect } from './share-menu-select';
import { ShareSettingRow } from './share-setting-row';
import { ShareTimeLeft } from './share-time-left';

/**
 * A share's three settings as quiet menus: who may open it, what they may do,
 * and when it ends. A choice the others rule out (write over a link, a week
 * of write) is there and disabled.
 */
export function ShareSettingMenus({
  share,
  panel,
}: {
  share: SessionShare | null;
  panel: Pick<
    ReturnType<typeof useShareSessionPanel>,
    'shown' | 'access' | 'asked' | 'busy' | 'change' | 'pickAccess'
  >;
}) {
  const { t } = useTranslation();
  const { shown, access, asked, busy } = panel;
  const audienceOptions = [
    {
      value: 'people' as const,
      label: t('sessions.share.audiences.people'),
      description:
        share?.audience === 'link'
          ? t('sessions.share.audienceHints.peopleFromLink')
          : t('sessions.share.audienceHints.people'),
      icon: <LockIcon />,
      disabled: share?.audience === 'link',
    },
    {
      value: 'link' as const,
      label: t('sessions.share.audiences.link'),
      description: t('sessions.share.audienceHints.link'),
      icon: <GlobeIcon />,
    },
  ];
  const accessOptions = [
    {
      value: 'read' as const,
      label: t('sessions.share.access.read.label'),
      description: t('sessions.share.access.read.hint'),
      icon: <EyeIcon />,
    },
    {
      value: 'write' as const,
      label: t('sessions.share.access.write.label'),
      description:
        shown.audience === 'link'
          ? t('sessions.share.writeLocked')
          : t('sessions.share.access.write.hint'),
      icon: <TerminalIcon />,
      disabled: shown.audience === 'link',
      warning: true,
    },
  ];
  const lifetimeOptions = SHARE_LIFETIME_CHOICES.map((choice) => ({
    value: choice,
    label: t(`sessions.share.lifetimes.${choice}`),
    disabled: !lifetimeAllowed(access, choice),
  }));

  return (
    <div className="flex flex-col">
      <ShareSettingRow
        icon={shown.audience === 'link' ? <GlobeIcon /> : <LockIcon />}
        label={t('sessions.share.generalAccess')}
        hint={t(`sessions.share.audienceHints.${shown.audience}`)}
        control={
          <ShareMenuSelect<SessionShareAudience>
            label={t('sessions.share.generalAccess')}
            value={shown.audience}
            current={t(`sessions.share.audiencesShort.${shown.audience}`)}
            options={audienceOptions}
            disabled={busy}
            onChange={(audience) => panel.change({ audience })}
          />
        }
      />
      <ShareSettingRow
        icon={access === 'write' ? <TerminalIcon /> : <EyeIcon />}
        label={t('sessions.share.permission')}
        hint={t(`sessions.share.accessHints.${access}`)}
        control={
          <ShareMenuSelect<SessionShareAccess>
            label={t('sessions.share.permission')}
            value={access}
            current={t(`sessions.share.access.${access}.label`)}
            options={accessOptions}
            disabled={busy}
            onChange={panel.pickAccess}
          />
        }
      />
      <ShareSettingRow
        icon={<ClockIcon />}
        label={t('sessions.share.expires')}
        hint={
          access === 'write' ? t('sessions.share.expiresWrite') : t('sessions.share.expiresRead')
        }
        control={
          <ShareMenuSelect<ShareLifetimeChoice>
            label={t('sessions.share.expires')}
            value={shown.lifetime}
            current={
              share && !asked ? (
                <ShareTimeLeft at={share.expiresAt} />
              ) : (
                t(`sessions.share.lifetimes.${shown.lifetime}`)
              )
            }
            options={lifetimeOptions}
            disabled={busy}
            onChange={(lifetime) => panel.change({ lifetime })}
          />
        }
      />
    </div>
  );
}
