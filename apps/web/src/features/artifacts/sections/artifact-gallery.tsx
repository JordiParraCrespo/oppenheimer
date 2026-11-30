import { ArtifactCard, ArtifactCardGrid, EmptyState, useNow } from '@oppenheimer/design-system-web';
import { FileCode2, Link2 } from '@oppenheimer/design-system-web/icons';
import { useBots, useSuspenseArtifacts } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatAge } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * The workspace's artifacts as cards, last changed first: each one's kind,
 * title, the bot that published it and when. A card opens the page. It reads
 * under Suspense, in the screen's `QueryState`; a refetch that fails keeps
 * the cards and says so above them. A bot's name is a plain read beside it,
 * so the cards never wait on the bots.
 */
export function ArtifactGallery() {
  const { t } = useTranslation();
  const { data: artifacts, error } = useSuspenseArtifacts();
  // One tick for the list: each card's age is read off it.
  const now = useNow(60_000);
  const { data: botNames } = useBots({
    select: (bots) => new Map(bots.map((bot) => [bot.id, bot.name])),
  });

  if (artifacts.length === 0) {
    return (
      <EmptyState>
        <EmptyState.Header>
          <EmptyState.Media variant="icon">
            <FileCode2 />
          </EmptyState.Media>
          <EmptyState.Title>{t('artifacts.list.emptyTitle')}</EmptyState.Title>
          <EmptyState.Description>{t('artifacts.list.empty')}</EmptyState.Description>
        </EmptyState.Header>
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {error ? <ErrorAlert error={error} fallback={t('artifacts.list.failed')} /> : null}
      <ArtifactCardGrid>
        {artifacts.map((artifact) => (
          <ArtifactCard
            key={artifact.id}
            kind={artifact.format}
            title={artifact.title}
            meta={
              <>
                <span className="truncate">
                  {artifact.botId
                    ? (botNames?.get(artifact.botId) ?? '')
                    : t('artifacts.list.deletedBot')}
                </span>
                <span aria-hidden>·</span>
                <span className="shrink-0">{formatAge(artifact.updatedAt, now, t)}</span>
                {artifact.shareSlug ? (
                  <>
                    <span aria-hidden>·</span>
                    <span className="flex shrink-0 items-center gap-1">
                      <Link2 aria-hidden className="size-3" />
                      {t('artifacts.list.shared')}
                    </span>
                  </>
                ) : null}
              </>
            }
            render={<Link to="/artifacts/$artifactId" params={{ artifactId: artifact.id }} />}
          />
        ))}
      </ArtifactCardGrid>
    </div>
  );
}
