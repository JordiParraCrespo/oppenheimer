import { BrandMark, ChatHeader, Wordmark } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The whole page of a shared artifact, for a reader who may have no account:
 * one bar with the mark (a plain link home), the page's title and its byline,
 * and the page filling the window under it. No console around it. A page
 * with nothing to name (a link that opens nothing, a read in flight) shows
 * the wordmark alone.
 */
export function SharedArtifactFrame({
  title,
  meta,
  children,
}: {
  title?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex h-dvh flex-col">
      <ChatHeader
        leading={
          <a
            href="/"
            aria-label={t('artifacts.shared.home')}
            className="flex shrink-0 items-center rounded-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {title ? <BrandMark size={20} /> : <Wordmark size={16} />}
          </a>
        }
        title={
          title ? (
            <span className="flex min-w-0 items-center gap-2.5">
              <span aria-hidden className="h-4 w-px shrink-0 bg-border-subtle" />
              <span className="truncate">{title}</span>
            </span>
          ) : null
        }
        meta={meta}
        className="h-(--tab-bar-h) border-b border-border-subtle"
      />
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
