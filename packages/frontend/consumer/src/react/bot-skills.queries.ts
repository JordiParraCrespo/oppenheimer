'use client';

import { AppError } from '@oppenheimer/frontend-core';
import { useQuery, useSuspenseQuery, withCacheOnSuccess } from '@oppenheimer/frontend-core/react';
import {
  type QueryClient,
  type UseMutationOptions,
  useIsMutating,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BotSkillEntity,
  CreateBotSkillInput,
  UpdateBotSkillInput,
} from '../modules/bots/bot.entity';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';

/**
 * A bot's skills: Settings → Skills, the composer's `/` menu, and the panel
 * and the files beside the chat read one list, under the bot's detail key so deleting the bot drops it. Every write settles
 * by reading the list again: a rename reorders it, and the bot may have saved
 * one of its own since it was read.
 */

/**
 * With the connection down the read fails rather than waits: a Reload that only
 * waited would count as done, and what was typed in a skill's file be given up
 * for one nobody has read. A read that never waits is not sent again on its own
 * as the connection returns, so that is asked for.
 */
const skillsQuery = (app: ReturnType<typeof useConsumerApp>, id: string) => ({
  queryKey: botsKeys.skillList(id),
  queryFn: () => app.bots.findSkills(id),
  networkMode: 'always' as const,
  refetchOnReconnect: true,
});

/** A bot's skills by name, under a Suspense `QueryState`. */
export function useSuspenseBotSkills(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<BotSkillEntity[], Error>(skillsQuery(app, id));
}

/**
 * A bot's skills for the composer's `/` menu, every one of them: the menu
 * offers those the person may run, and a skill of the bot's own under a
 * built-in skill's name hides the built-in whether or not they may run it,
 * since `/<name>` then means the bot's own. It draws nothing while they load
 * or when the read fails, so it is no `QueryState` site, and the menu reads it
 * only while it is open (`enabled`).
 */
export function useBotSlashCommands(id: string, enabled: boolean) {
  const app = useConsumerApp();
  return useQuery<BotSkillEntity[], Error>({ ...skillsQuery(app, id), enabled });
}

/**
 * A bot's skills for an open file's bar: its name, and the picker of the
 * others, which says itself that they are loading or could not be read.
 */
export function useBotSkills(id: string) {
  return useBotSlashCommands(id, true);
}

export interface AddBotSkillVariables extends CreateBotSkillInput {
  id: string;
}

export interface UpdateBotSkillVariables extends UpdateBotSkillInput {
  id: string;
  skillId: string;
}

export interface DeleteBotSkillVariables {
  id: string;
  skillId: string;
}

/** A skill that was deleted elsewhere: its list is read again, and says so wherever it is open. */
function readAgainWhenGone(queryClient: QueryClient, id: string, error: Error) {
  if (error instanceof AppError && error.status === 404)
    void queryClient.invalidateQueries({ queryKey: botsKeys.skills(id) });
}

/** A write to a bot's skills, settled by reading its list again. With the connection down it fails at once. */
function useSkillWrite<TData, TVariables extends { id: string }>(
  write: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, Error, TVariables>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    networkMode: 'always',
    ...withCacheOnSuccess(options, (_data, { id }) =>
      queryClient.invalidateQueries({ queryKey: botsKeys.skills(id) }),
    ),
    onError: (error, variables, result, context) => {
      readAgainWhenGone(queryClient, variables.id, error);
      return options?.onError?.(error, variables, result, context);
    },
  });
}

export function useAddBotSkill(
  options?: UseMutationOptions<BotSkillEntity, Error, AddBotSkillVariables>,
) {
  const app = useConsumerApp();
  return useSkillWrite(
    ({ id, ...skill }: AddBotSkillVariables) => app.bots.addSkill(id, skill),
    options,
  );
}

export function useUpdateBotSkill(
  options?: UseMutationOptions<BotSkillEntity, Error, UpdateBotSkillVariables>,
) {
  const app = useConsumerApp();
  return useSkillWrite(
    ({ id, skillId, ...change }: UpdateBotSkillVariables) =>
      app.bots.updateSkill(id, skillId, change),
    options,
  );
}

export function useDeleteBotSkill(
  options?: UseMutationOptions<void, Error, DeleteBotSkillVariables>,
) {
  const app = useConsumerApp();
  return useSkillWrite(
    ({ id, skillId }: DeleteBotSkillVariables) => app.bots.removeSkill(id, skillId),
    options,
  );
}

/** What a skill's file saves: a new one whole, or the words that changed over the revision they were typed on. */
export type SaveBotSkillVariables =
  | { skillId: null; skill: CreateBotSkillInput }
  | { skillId: string; change: UpdateBotSkillInput & { baseRevision: number } };

/**
 * A skill saved from its file, and whether one is on its way: one begun by an
 * editor that has closed since counts too. A save over a revision written since
 * is refused (`conflictRevision`). With the connection down it fails at once
 * and says so.
 */
export function useBotSkillSave(id: string, skillId: string | null) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const mutationKey = botsKeys.skillSave(id, skillId);
  const save = useMutation<BotSkillEntity, Error, SaveBotSkillVariables>({
    mutationKey,
    networkMode: 'always',
    mutationFn: (variables) =>
      variables.skillId === null
        ? app.bots.addSkill(id, variables.skill)
        : app.bots.updateSkill(id, variables.skillId, variables.change),
    onSuccess: (saved) => {
      queryClient.setQueryData<BotSkillEntity[]>(
        botsKeys.skillList(id),
        (skills) =>
          skills && [...skills.filter((skill) => skill.id !== saved.id), saved].sort(byName),
      );
      void queryClient.invalidateQueries({ queryKey: botsKeys.skills(id) });
    },
    onError: (error) => readAgainWhenGone(queryClient, id, error),
  });
  const saving = useIsMutating({ mutationKey }) > 0;
  return { save, saving };
}

/** As the API lists them. */
const byName = (one: BotSkillEntity, other: BotSkillEntity) => (one.name < other.name ? -1 : 1);

/** The skills as they are now, after a conflict; it throws when they could not be read. */
export function useReloadBotSkills() {
  const queryClient = useQueryClient();
  return (id: string) =>
    queryClient.invalidateQueries({ queryKey: botsKeys.skills(id) }, { throwOnError: true });
}
