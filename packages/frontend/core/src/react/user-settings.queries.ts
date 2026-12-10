'use client';
import { type UseQueryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { UserSettingsEntity } from '../modules/user-settings/user-settings.entity';
import { useOppenheimerApp } from './context';
import { type HookMutationOptions, withCacheOnSuccess } from './mutations';
import { useQuery } from './query';

const userSettingsKeys = {
  all: ['userSettings'] as const,
  me: () => [...userSettingsKeys.all, 'me'] as const,
};

export function useUserSettings(
  options?: Omit<UseQueryOptions<UserSettingsEntity, Error>, 'queryKey' | 'queryFn'>,
) {
  const app = useOppenheimerApp();

  return useQuery({
    queryKey: userSettingsKeys.me(),
    queryFn: () => app.userSettings.get(),
    ...options,
  });
}

/**
 * Sets the attended-time idle threshold, in seconds. As for the Remote Control switch,
 * a read in flight is cancelled first and the saved record goes into the cache.
 */
export function useSetAttentionIdle(
  options?: HookMutationOptions<UserSettingsEntity, Error, number>,
) {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (seconds: number) => app.userSettings.setAttentionIdle(seconds),
    ...withCacheOnSuccess(options, (settings) => {
      queryClient.setQueryData(userSettingsKeys.me(), settings);
    }),
    onMutate: async (...args) => {
      await queryClient.cancelQueries({ queryKey: userSettingsKeys.me() });
      return options?.onMutate?.(...args);
    },
  });
}

/**
 * Turns "Show sessions in the Claude app" on or off. A settings read already
 * in flight is cancelled first, so it cannot land after the save with the old
 * value; the answer is the whole settings record, written into the cache so
 * the switch shows what the API saved, not what was asked.
 */
export function useSetClaudeRemoteControl(
  options?: HookMutationOptions<UserSettingsEntity, Error, boolean>,
) {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) => app.userSettings.setClaudeRemoteControl(enabled),
    ...withCacheOnSuccess(options, (settings) => {
      queryClient.setQueryData(userSettingsKeys.me(), settings);
    }),
    onMutate: async (...args) => {
      await queryClient.cancelQueries({ queryKey: userSettingsKeys.me() });
      return options?.onMutate?.(...args);
    },
  });
}
