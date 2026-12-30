import {
  ArtifactCard,
  ArtifactCardGrid,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  useNow,
} from '@oppenheimer/design-system-web';
import { FileCode2, Link2, Trash2 } from '@oppenheimer/design-system-web/icons';
import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useBots, useSuspenseArtifacts } from '@oppenheimer/frontend-consumer/react';
import { BulkDeleteBar, ErrorAlert, formatAge, useMultiSelection } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteArtifactDialog } from '../../dialogs/delete-artifact';
import { DeleteArtifactsDialog } from '../../dialogs/delete-artifacts';
import { ArtifactFilters } from './artifact-filters';
import { type ArtifactsSearch, filterArtifacts } from './lib/artifacts-search';

/**
 * The workspace's artifacts as cards, last changed first: each one's kind,
 * title, the bot that published it and when. A card opens the page. It reads
 * under Suspense, in the screen's `QueryState`; a refetch that fails keeps
 * what was last read, cards or none, and says so above it. A bot's name is a
 * plain read beside it, so the cards never wait on the bots.
 *
 * The filter row narrows the cards (`search`, kept in the address). Each card
 * has a Delete on hover, and a checkbox: while any is picked, a click on a
 * card toggles it rather than opening it, and the selection bar at the foot
 * deletes them all. A card the filters hide leaves the selection, so Select
 * all and Delete only reach the cards in view.
 */
export function ArtifactGallery({
  search,
  onSearchChange,
}: {
  search: ArtifactsSearch;
  onSearchChange: (next: Partial<ArtifactsSearch>) => void;
}) {
  const { t } = useTranslation();
  const { data: all, error } = useSuspenseArtifacts();
  // One tick for the list: each card's age is read off it.
  const now = useNow(60_000);
  const { data: botNames } = useBots({
    select: (bots) => new Map(bots.map((bot) => [bot.id, bot.name])),
  });
  const artifacts = filterArtifacts(all, search);
  const selection = useMultiSelection(artifacts.map((artifact) => artifact.id));
  const [deleting, setDeleting] = useState<ArtifactSummary | null>(null);
  const [deletingMany, setDeletingMany] = useState<ArtifactSummary[] | null>(null);

  const failure = <ErrorAlert error={error} fallback={t('artifacts.list.failed')} />;

  if (all.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {failure}
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <FileCode2 />
            </EmptyState.Media>
            <EmptyState.Title>{t('artifacts.list.emptyTitle')}</EmptyState.Title>
            <EmptyState.Description>{t('artifacts.list.empty')}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {failure}
      <ArtifactFilters
        artifacts={all}
        botNames={botNames}
        search={search}
        onChange={onSearchChange}
      />
      {artifacts.length === 0 ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('artifacts.filters.noMatchTitle')}</EmptyState.Title>
            <EmptyState.Description>{t('artifacts.filters.noMatch')}</EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>
            <Button
              variant="secondary"
              onClick={() =>
                onSearchChange({ q: undefined, bot: undefined, kind: undefined, shared: undefined })
              }
            >
              {t('artifacts.filters.clear')}
            </Button>
          </EmptyState.Content>
        </EmptyState>
      ) : (
        <ArtifactCardGrid>
          {artifacts.map((artifact) => {
            const picked = selection.has(artifact.id);
            return (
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
                selected={picked}
                selecting={selection.any}
                select={
                  <Checkbox
                    checked={picked}
                    onCheckedChange={(on, details) =>
                      selection.check(artifact.id, on, details.event)
                    }
                    aria-label={t('artifacts.selection.selectOne', { title: artifact.title })}
                  />
                }
                action={
                  <IconButton
                    size="sm"
                    variant="quiet"
                    className="bg-card/90 backdrop-blur-sm"
                    aria-label={t('artifacts.list.deleteOne', { title: artifact.title })}
                    title={t('artifacts.page.delete')}
                    onClick={() => setDeleting(artifact)}
                  >
                    <Trash2 />
                  </IconButton>
                }
                onClick={(event) => selection.clickCard(artifact.id, event)}
                render={
                  <Link to="/plan/artifacts/$artifactId" params={{ artifactId: artifact.id }} />
                }
              />
            );
          })}
        </ArtifactCardGrid>
      )}
      <BulkDeleteBar
        selection={selection}
        label={t('artifacts.selection.label')}
        count={t('artifacts.selection.count', { count: selection.keys.length })}
        onDelete={() => setDeletingMany(artifacts.filter((artifact) => selection.has(artifact.id)))}
      />
      {deleting ? (
        <DeleteArtifactDialog artifact={deleting} onClose={() => setDeleting(null)} />
      ) : null}
      {deletingMany ? (
        <DeleteArtifactsDialog
          artifacts={deletingMany}
          onLeft={selection.keep}
          onClose={() => setDeletingMany(null)}
        />
      ) : null}
    </div>
  );
}
