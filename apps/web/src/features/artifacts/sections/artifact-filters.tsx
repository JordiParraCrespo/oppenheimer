import { Button, FacetSelect } from '@oppenheimer/design-system-web';
import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { ArtifactSearchField } from '../components/artifact-search-field';
import { type ArtifactsSearch, DELETED_BOT, isFiltered } from '../lib/artifacts-search';

/** The facets' first option: nothing narrowed. */
const ALL = 'all';

/**
 * The gallery's filter row: a search over titles, then Bot, Kind and Sharing,
 * each with how many artifacts it holds, and Clear while any narrows the
 * cards. Bot lists only the bots that published something, by name once the
 * bots answer. Props only: the screen keeps the filters in the address.
 */
export function ArtifactFilters({
  artifacts,
  botNames,
  search,
  onChange,
}: {
  artifacts: readonly ArtifactSummary[];
  botNames: ReadonlyMap<string, string> | undefined;
  search: ArtifactsSearch;
  onChange: (next: Partial<ArtifactsSearch>) => void;
}) {
  const { t } = useTranslation();
  const byBot = new Map<string, number>();
  let pages = 0;
  let shared = 0;
  for (const artifact of artifacts) {
    const bot = artifact.botId ?? DELETED_BOT;
    byBot.set(bot, (byBot.get(bot) ?? 0) + 1);
    if (artifact.format === 'html') pages += 1;
    if (artifact.shareSlug) shared += 1;
  }
  const botOptions = [...byBot]
    .map(([id, count]) => ({
      value: id,
      label: id === DELETED_BOT ? t('artifacts.list.deletedBot') : (botNames?.get(id) ?? '…'),
      count,
    }))
    .sort((a, b) => Number(a.value === DELETED_BOT) - Number(b.value === DELETED_BOT));
  // A bot picked from a link that published nothing here still reads as picked.
  if (search.bot && !byBot.has(search.bot)) {
    botOptions.push({ value: search.bot, label: botNames?.get(search.bot) ?? '…', count: 0 });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ArtifactSearchField
        label={t('artifacts.filters.search')}
        value={search.q ?? ''}
        onChange={(q) => onChange({ q: q.trim() ? q : undefined })}
      />
      <FacetSelect
        variant="pill"
        label={t('artifacts.filters.bot')}
        value={search.bot ?? ALL}
        onValueChange={(value) => onChange({ bot: value === ALL ? undefined : value })}
        options={[
          { value: ALL, label: t('artifacts.filters.allBots'), count: artifacts.length },
          ...botOptions,
        ]}
      />
      <FacetSelect
        variant="pill"
        label={t('artifacts.filters.kind')}
        value={search.kind ?? ALL}
        onValueChange={(value) =>
          onChange({ kind: value === 'html' || value === 'markdown' ? value : undefined })
        }
        options={[
          { value: ALL, label: t('artifacts.filters.allKinds'), count: artifacts.length },
          { value: 'html', label: t('artifacts.filters.pages'), count: pages },
          {
            value: 'markdown',
            label: t('artifacts.filters.documents'),
            count: artifacts.length - pages,
          },
        ]}
      />
      <FacetSelect
        variant="pill"
        label={t('artifacts.filters.sharing')}
        value={search.shared ?? ALL}
        onValueChange={(value) =>
          onChange({ shared: value === 'yes' || value === 'no' ? value : undefined })
        }
        options={[
          { value: ALL, label: t('artifacts.filters.anySharing'), count: artifacts.length },
          { value: 'yes', label: t('artifacts.filters.shared'), count: shared },
          { value: 'no', label: t('artifacts.filters.private'), count: artifacts.length - shared },
        ]}
      />
      {isFiltered(search) ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            onChange({ q: undefined, bot: undefined, kind: undefined, shared: undefined })
          }
        >
          {t('artifacts.filters.clear')}
        </Button>
      ) : null}
    </div>
  );
}
