import { AccessList, AccessRow, Avatar } from '@oppenheimer/design-system-web';
import { GlobeIcon } from '@oppenheimer/design-system-web/icons';
import type { SessionShare } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { initialsOf } from '../lib/share-session';

/**
 * Who has access to a shared session: its owner, then the link as a row of
 * its own or each person, with × to take one off.
 */
export function ShareAccessList({
  share,
  me,
  busy,
  onRemove,
  onStop,
}: {
  share: SessionShare;
  /** The reader's own id, so the owner's row says "you". */
  me: string | undefined;
  /** A write is in flight: no row can be taken off. */
  busy: boolean;
  onRemove: (email: string) => void;
  /** × on the link: stop sharing. */
  onStop: () => void;
}) {
  const { t } = useTranslation();
  const role = t(`sessions.share.roles.${share.access}`);
  return (
    <AccessList aria-label={t('sessions.share.whoHasAccess')}>
      {share.sharedBy ? (
        <AccessRow
          avatar={
            <Avatar size="sm" variant="accent">
              {initialsOf(share.sharedBy.name)}
            </Avatar>
          }
          name={share.sharedBy.name}
          sub={
            share.sharedBy.id === me
              ? t('sessions.share.you', { email: share.sharedBy.email })
              : share.sharedBy.email
          }
          role={t('sessions.share.roles.owner')}
        />
      ) : null}
      {share.audience === 'link' ? (
        <AccessRow
          avatar={
            <Avatar size="sm">
              <GlobeIcon className="size-3" />
            </Avatar>
          }
          name={t('sessions.share.anyoneRow')}
          sub={t('sessions.share.anyoneRowHint')}
          role={role}
          removeLabel={t('sessions.share.removeAccess')}
          onRemove={busy ? undefined : onStop}
        />
      ) : (
        share.people.map((email) => (
          <AccessRow
            key={email}
            avatar={<Avatar size="sm">{initialsOf(email)}</Avatar>}
            name={email}
            sub={t('sessions.share.outside')}
            role={role}
            removeLabel={t('sessions.share.removeAccess')}
            onRemove={busy ? undefined : () => onRemove(email)}
          />
        ))
      )}
    </AccessList>
  );
}
