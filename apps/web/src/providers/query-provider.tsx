import { CONSUMER_PERSISTED_FEATURES } from '@oppenheimer/frontend-consumer/react';
import { accountStorage, type OppenheimerApp } from '@oppenheimer/frontend-core';
import { createQueryClient, createQueryPersistOptions } from '@oppenheimer/frontend-core/react';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import {
  PersistQueryClientProvider,
  removeOldestQuery,
} from '@tanstack/react-query-persist-client';
import { useState } from 'react';

const persistOptions = {
  persister: createAsyncStoragePersister({
    // The tab's account's store: the cache is kept as
    // `<user id>:oppenheimer.query-cache`, so two tabs on two accounts never
    // write over each other's, and a switch never restores the previous
    // account's. Unusable storage (Safari's private mode) keeps nothing, and
    // the cache stays in memory.
    storage: accountStorage,
    key: 'oppenheimer.query-cache',
    // localStorage caps out around 5 MB. Rather than lose the whole cache to a
    // quota error, drop the oldest query and try again.
    retry: removeOldestQuery,
  }),
  // The app version, injected by Vite: a release that changes a response shape
  // starts from a clean cache instead of hydrating entries it can't read.
  ...createQueryPersistOptions(__APP_VERSION__, {
    persistedFeatures: CONSUMER_PERSISTED_FEATURES,
  }),
};

export function QueryProvider({
  app,
  children,
}: {
  /** The app whose session a 401 expires: the same one `OppenheimerAppProvider` provides. */
  app: OppenheimerApp;
  children: React.ReactNode;
}) {
  // A 401 anywhere expires the session and forgets its cache, which sends the
  // router to /login; a 4xx is never retried.
  const [queryClient] = useState(() => createQueryClient(app));

  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      {children}
    </PersistQueryClientProvider>
  );
}
