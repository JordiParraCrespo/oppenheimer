import { useNow } from '@oppenheimer/design-system-web';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { useTranslation } from 'react-i18next';
import type { FolderListing, FolderSearchResult } from '../lib/folder-listing';
import { FolderBrowser } from './folder-browser';

/**
 * The folder chip's open popup for one host: the product's folder picker
 * reads (`useHostFolderPicker`, passed in as `picker`, so the kit names no
 * product package) drawn as `FolderBrowser`, with each failure said in the
 * reader's words. New session's and Start session's folder chips both mount
 * it, only while their popup is open.
 */
export function HostFolderBrowser({
  picker,
  onUse,
}: {
  picker: {
    input: string;
    setInput: (input: string) => void;
    hostName: string | null;
    home: string | null;
    listing: FolderListing | undefined;
    missing: boolean;
    loading: boolean;
    error: unknown;
    search: FolderSearchResult | undefined;
    searching: boolean;
    searchError: unknown;
    retrySearch: () => void;
  };
  /** An absolute path on the host, and the host's home as the picker knows it. */
  onUse: (path: string, home: string | null) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const now = useNow(CORE_CONFIG.clock.everyMinuteMs);

  return (
    <FolderBrowser
      input={picker.input}
      onInputChange={picker.setInput}
      hostName={picker.hostName ?? t('common.launch.folder.hostFallback')}
      home={picker.home}
      listing={picker.listing}
      missing={picker.missing}
      loading={picker.loading}
      failure={
        picker.error
          ? resolveError(picker.error, t('common.launch.folder.failed')).message
          : undefined
      }
      search={picker.search}
      searching={picker.searching}
      searchFailure={
        picker.searchError
          ? resolveError(picker.searchError, t('common.launch.folder.searchFailed')).message
          : undefined
      }
      onRetrySearch={picker.retrySearch}
      now={now}
      onUse={(path) => onUse(path, picker.home)}
    />
  );
}
