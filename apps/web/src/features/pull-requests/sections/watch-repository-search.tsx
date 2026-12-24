import {
  Button,
  ChipSelectCombobox,
  ChipSelectEmpty,
  ChipSelectItem,
  ChipSelectList,
  ChipSelectPopup,
  ChipSelectSearch,
  Popover,
  PopoverTrigger,
  toast,
} from '@oppenheimer/design-system-web';
import { Search } from '@oppenheimer/design-system-web/icons';
import {
  type SetRepositoryWatchVariables,
  useRepositorySearch,
  useSetRepositoryWatch,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { useSearchDraft } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Search repositories to watch: the repositories the installations reach, in
 * name order, a check on the watched ones. The API searches: the pane shows
 * its first matches for what was typed, once typing settles, and says how
 * many more there are to narrow down. Picking a row toggles it and the list
 * stays open, so several are chosen in one visit, the way a multi-select
 * quick pick works. A pick shows at once and holds until its own write settles,
 * so a second click on the same row asks for the opposite of what it shows and
 * an earlier write's answer does not flip it back.
 */
export function WatchRepositorySearch() {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [settled, setSettled] = useState('');
  const { draft, type } = useSearchDraft({ value: settled, onChange: setSettled });
  const [picks, setPicks] = useState<ReadonlyMap<string, SetRepositoryWatchVariables>>(new Map());
  const search = useRepositorySearch(settled.trim());
  const watch = useSetRepositoryWatch({
    onError: (error) => toast.error(resolveError(error, t('pullRequests.watch.failed')).message),
    onSettled: (_data, _error, pick) =>
      setPicks((current) => {
        const key = keyOf(pick.repository);
        if (current.get(key) !== pick) return current;
        const next = new Map(current);
        next.delete(key);
        return next;
      }),
  });
  const options = search.data?.items ?? [];
  const more = (search.data?.total ?? 0) - options.length;
  const term = settled.trim();
  const label = t('pullRequests.watch.search');

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSettled('');
      }}
    >
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <Search />
        {t('pullRequests.watch.add')}
      </PopoverTrigger>
      <ChipSelectPopup width={320} maxHeight={320} side="bottom" align="start">
        <ChipSelectCombobox query={draft} onQueryChange={type}>
          <ChipSelectSearch placeholder={label} aria-label={label} />
          <ChipSelectList aria-label={label} aria-multiselectable>
            {options.length ? (
              <>
                {options.map((repository) => {
                  const key = keyOf(repository);
                  const watching = picks.get(key)?.watching ?? repository.watching;
                  return (
                    <ChipSelectItem
                      key={key}
                      mono
                      density="menu"
                      selected={watching}
                      description={
                        repository.isPrivate ? t('pullRequests.watch.private') : undefined
                      }
                      onClick={() => {
                        const pick = { repository, watching: !watching };
                        setPicks((current) => new Map(current).set(key, pick));
                        watch.mutate(pick);
                      }}
                    >
                      {repository.fullName}
                    </ChipSelectItem>
                  );
                })}
                {more > 0 ? (
                  <ChipSelectEmpty>{t('pullRequests.watch.more', { count: more })}</ChipSelectEmpty>
                ) : null}
              </>
            ) : search.isError ? (
              <ChipSelectEmpty>{t('pullRequests.watch.searchFailed')}</ChipSelectEmpty>
            ) : (
              <ChipSelectEmpty live={search.isPending}>
                {search.isPending
                  ? t('pullRequests.watch.loading')
                  : term
                    ? t('pullRequests.watch.noMatch', { query: term })
                    : t('pullRequests.watch.none')}
              </ChipSelectEmpty>
            )}
          </ChipSelectList>
        </ChipSelectCombobox>
      </ChipSelectPopup>
    </Popover>
  );
}

function keyOf(repository: { installationId: string; githubRepoId: number }) {
  return `${repository.installationId}:${repository.githubRepoId}`;
}
