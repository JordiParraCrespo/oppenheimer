import {
  ArtifactCard,
  ArtifactCardGrid,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  TaskSelectionBar,
  useNow,
} from '@oppenheimer/design-system-web';
import { FileCode2, Link2, Trash2, X } from '@oppenheimer/design-system-web/icons';
import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useBots, useSuspenseArtifacts } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatAge, useMultiSelection } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteArtifactDialog } from '../dialogs/delete-artifact';
import { DeleteArtifactsDialog } from '../dialogs/delete-artifacts';
import { type ArtifactsSearch, filterArtifacts } from '../lib/artifacts-search';
import { ArtifactFilters } from './artifact-filters';

/**
 * The workspace's artifacts as cards, last changed first: each one's kind,
 * title, the bot that published it and when. A card opens the page. It reads
 * under Suspense, in the screen's `QueryState`; a refetch that fails keeps
 * the cards and says so above them. A bot's name is a plain read beside it,
 * so the cards never wait on the bots.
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

  if (all.length === 0) {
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
    <div className="flex flex-col gap-4">
      {error ? <ErrorAlert error={error} fallback={t('artifacts.list.failed')} /> : null}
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
                      selection.toggle(
                        artifact.id,
                        on,
                        details.event instanceof MouseEvent && details.event.shiftKey,
                      )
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
                onClick={(event) => {
                  if (!selection.any) return;
                  event.preventDefault();
                  selection.toggle(artifact.id, !picked, event.shiftKey);
                }}
                render={<Link to="/artifacts/$artifactId" params={{ artifactId: artifact.id }} />}
              />
            );
          })}
        </ArtifactCardGrid>
      )}
      {selection.any ? (
        <TaskSelectionBar
          aria-label={t('artifacts.selection.label')}
          count={t('artifacts.selection.count', { count: selection.keys.length })}
        >
          <Button size="sm" variant="ghost" onClick={selection.toggleAll}>
            {selection.all
              ? t('artifacts.selection.selectNone')
              : t('artifacts.selection.selectAll')}
          </Button>
          <IconButton
            size="sm"
            variant="quiet"
            aria-label={t('artifacts.selection.delete')}
            title={t('artifacts.selection.delete')}
            onClick={() =>
              setDeletingMany(artifacts.filter((artifact) => selection.has(artifact.id)))
            }
          >
            <Trash2 />
          </IconButton>
          <IconButton
            size="sm"
            variant="quiet"
            aria-label={t('artifacts.selection.clear')}
            title={t('artifacts.selection.clear')}
            onClick={selection.clear}
          >
            <X />
          </IconButton>
        </TaskSelectionBar>
      ) : null}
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
