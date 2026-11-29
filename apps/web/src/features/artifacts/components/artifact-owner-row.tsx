import { Avatar } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The one person with access to a page: their avatar, their name marked as
 * them, their email in full under it, and Owner at the row's right edge. An
 * open row, no card around it, since nobody else is listed beside it.
 */
export function ArtifactOwnerRow({ name, email }: { name: string; email: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-12 items-center gap-3" role="listitem">
      <Avatar size="md" variant="accent">
        {(name || email || '?').slice(0, 1)}
      </Avatar>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="truncate text-[13.5px] text-fg">
          {name || email}
          <span className="text-fg-subtle"> {t('artifacts.share.youMark')}</span>
        </span>
        {name && email ? (
          <span className="text-[12px] break-all text-fg-subtle">{email}</span>
        ) : null}
      </span>
      <span className="shrink-0 text-[13px] text-fg-muted">{t('artifacts.share.owner')}</span>
    </div>
  );
}
