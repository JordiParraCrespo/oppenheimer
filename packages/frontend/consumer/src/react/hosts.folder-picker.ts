import { AppError } from '@oppenheimer/frontend-core';
import { useTimeout } from '@oppenheimer/frontend-core/react';
import { expandPath, folderSearchTerm, HOME, parseFolderInput } from '@oppenheimer/shared/sessions';
import { useState } from 'react';
import { useHostFolderSearch, useHostFolders, useHosts } from './hosts.queries';

/** The host's answers that mean "there is no folder there", not "the host could not say". */
const MISSING = ['SESSIONS_028', 'SESSIONS_029'];

/** The host's answer when its runner predates the search. */
const UNSUPPORTED = 'SESSIONS_026';

/** How long typing pauses before the host is asked to search: each search walks its disk. */
const SEARCH_PAUSE_MS = 250;

/**
 * The folder picker's reads of one host, for New session's and Start
 * session's folder chip alike: what is typed, and the host's listing of the
 * folder it names, read now through the runner. Mount it only while the popup
 * is open, so a closed chip asks the host nothing.
 *
 * The home listing is read first and always: it is where the picker starts,
 * it says what `~` is, and every answer carries the recent folders. A folder
 * typed under `~` waits for it. A bare name typed is also searched for under
 * home once typing pauses; a search the host cannot make (an older runner)
 * leaves the listing as it is (`searchError` null), and any other failure is
 * returned to be said where the results would be. `rememberedHome` is this
 * host's home as last seen, so `~` reads before the first answer.
 */
export function useHostFolderPicker(
  hostId: string,
  { start, rememberedHome }: { start: string; rememberedHome: string | null },
) {
  const [input, setInput] = useState(start);
  const { data: hostName } = useHosts({
    select: (hosts) => hosts.find((host) => host.id === hostId)?.name,
  });

  const homeRead = useHostFolders(hostId, null);
  const home = homeRead.data?.home ?? rememberedHome;
  const { dir } = parseFolderInput(input);
  const absolute = dir === HOME ? null : expandPath(dir, home);
  // A path under `~` before anyone has said where home is: the home read is
  // in flight, and this one waits on it rather than asking for a guess.
  const waiting = absolute === undefined;
  const listing = useHostFolders(hostId, absolute ?? null);

  const term = folderSearchTerm(input);
  const asked = useSettledTerm(term);
  const search = useHostFolderSearch(hostId, asked);
  const settled = term !== null && asked === term;
  const unsupported = search.error instanceof AppError && search.error.code === UNSUPPORTED;

  const error = waiting ? homeRead.error : listing.error;
  const missing = error instanceof AppError && MISSING.includes(error.code);

  return {
    input,
    setInput,
    hostName: hostName ?? null,
    home,
    listing: waiting ? undefined : listing.data,
    missing,
    loading: !error && (waiting || listing.isPending),
    /** A listing the host could not give, other than a folder that is not there. */
    error: error && !missing ? error : null,
    search: settled && !search.error ? search.data : undefined,
    searching: term !== null && !search.error && (asked !== term || search.isFetching),
    searchError: settled && search.error && !unsupported ? search.error : null,
    retrySearch: () => void search.refetch(),
  };
}

export type HostFolderPicker = ReturnType<typeof useHostFolderPicker>;

/** `term`, once it has held still for the pause. */
function useSettledTerm(term: string | null): string | null {
  const [settled, setSettled] = useState(term);
  // No term settles too: the same one typed again waits out its own pause.
  useTimeout(term ?? '', SEARCH_PAUSE_MS, () => setSettled(term));
  return settled;
}
