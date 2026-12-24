import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { searchText } from '@oppenheimer/frontend-web';
import { z } from 'zod';

/** The Bot facet's pick for pages whose bot was deleted: their `botId` is null. */
export const DELETED_BOT = 'deleted';

/**
 * Artifacts' filters, in the address so a narrowed gallery is a link: `q`
 * the words in a title, `bot` one bot's id (or `deleted`), `kind` pages or
 * documents, `shared` only the pages with a public link (`yes`) or without
 * one (`no`). A value of any other shape reads as absent.
 */
export const artifactsSearchSchema = z.object({
  q: searchText,
  bot: searchText,
  kind: z.enum(['html', 'markdown']).optional().catch(undefined),
  shared: z.enum(['yes', 'no']).optional().catch(undefined),
});
export type ArtifactsSearch = z.infer<typeof artifactsSearchSchema>;

/** Whether any filter narrows the gallery. */
export function isFiltered(search: ArtifactsSearch): boolean {
  return Boolean(search.q?.trim() || search.bot || search.kind || search.shared);
}

/** The artifacts every filter in `search` lets through, in the list's order. */
export function filterArtifacts(
  artifacts: readonly ArtifactSummary[],
  search: ArtifactsSearch,
): ArtifactSummary[] {
  const words = (search.q ?? '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return artifacts.filter((artifact) => {
    if (search.bot && (artifact.botId ?? DELETED_BOT) !== search.bot) return false;
    if (search.kind && artifact.format !== search.kind) return false;
    if (search.shared && (artifact.shareSlug !== null) !== (search.shared === 'yes')) return false;
    const title = artifact.title.toLocaleLowerCase();
    return words.every((word) => title.includes(word));
  });
}
