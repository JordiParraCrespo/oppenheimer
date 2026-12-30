import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { artifactsSearchSchema, filterArtifacts } from '../screens/artifacts/lib/artifacts-search';

/**
 * Artifacts' filters narrow the gallery together: a card shows only when the
 * title holds every word, its bot (or a deleted one) is the one picked, and
 * its kind and sharing match. A filter that matched by name, or let one
 * filter override another, would show a page the person narrowed away, and
 * then Select all would delete it.
 */
const artifact = (
  id: string,
  title: string,
  botId: string | null,
  format: ArtifactSummary['format'],
  shared: boolean,
) => ({ id, title, botId, format, shareSlug: shared ? `s-${id}` : null }) as ArtifactSummary;

const all = [
  artifact('1', 'Bot session investigation findings', 'oppie', 'markdown', false),
  artifact('2', 'Session cleanup findings', 'oppie', 'html', true),
  artifact('3', 'Weekly cost report', null, 'html', false),
];
const ids = (search: Parameters<typeof filterArtifacts>[1]) =>
  filterArtifacts(all, search).map((row) => row.id);

describe('filterArtifacts', () => {
  it('matches every word of the search in the title, in any case and order', () => {
    expect(ids({ q: 'FINDINGS session' })).toEqual(['1', '2']);
    expect(ids({ q: 'cleanup report' })).toEqual([]);
  });

  it('narrows by bot id, and reads a deleted bot as its own pick', () => {
    expect(ids({ bot: 'oppie' })).toEqual(['1', '2']);
    expect(ids({ bot: 'deleted' })).toEqual(['3']);
  });

  it('combines kind and sharing with the rest', () => {
    expect(ids({ kind: 'html', shared: 'no' })).toEqual(['3']);
    expect(ids({ bot: 'oppie', shared: 'yes', q: 'findings' })).toEqual(['2']);
  });
});

describe('artifactsSearchSchema', () => {
  it('reads a mistyped filter in a link as absent rather than failing the page', () => {
    expect(artifactsSearchSchema.parse({ kind: 'pdf', shared: 'maybe', q: '' })).toEqual({
      q: undefined,
      bot: undefined,
      kind: undefined,
      shared: undefined,
    });
  });
});
