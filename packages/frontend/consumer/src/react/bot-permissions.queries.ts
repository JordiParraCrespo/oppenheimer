'use client';

import { useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import type {
  BotPermissionRuleEffect,
  BotToolDecision,
  BotToolGroup,
} from '@oppenheimer/shared/schemas/bot';
import type { QueryClient } from '@tanstack/react-query';
import type { BotPermissionsEntity } from '../modules/bots/bot-permissions.entity';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';
import { mutation } from './mutation';

/**
 * What a bot may do on its own: every group's and every tool's Allow, Ask or
 * Off, the standing grants a yes left, and the plain-language rules. A write
 * answers the whole view, which replaces the cached one, so the writes go one
 * after the other; a delete answers nothing, so the view is read again.
 */
export function useSuspenseBotPermissions(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<BotPermissionsEntity, Error>({
    queryKey: botsKeys.permissions(id),
    queryFn: () => app.bots.findPermissions(id),
  });
}

/** The queue every write here shares. */
const PERMISSION_WRITES = 'bot-permissions';

/** Draws the view a write answered, over a read still on its way that may have left before it. */
async function drawView(
  queryClient: QueryClient,
  view: BotPermissionsEntity,
  { id }: { id: string },
): Promise<void> {
  const queryKey = botsKeys.permissions(id);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, view);
}

export interface SetBotToolDecisionVariables {
  id: string;
  tool: string;
  decision: BotToolDecision | 'default';
}

export const useSetBotToolDecision = mutation<BotPermissionsEntity, SetBotToolDecisionVariables>({
  queue: PERMISSION_WRITES,
  run: (app, { id, tool, decision }) => app.bots.setToolDecision(id, tool, decision),
  update: drawView,
});

export interface SetBotToolGroupDecisionVariables {
  id: string;
  group: BotToolGroup;
  decision: BotToolDecision | 'default';
}

/** One choice for a whole group, in place of what each of its tools was set to. */
export const useSetBotToolGroupDecision = mutation<
  BotPermissionsEntity,
  SetBotToolGroupDecisionVariables
>({
  queue: PERMISSION_WRITES,
  run: (app, { id, group, decision }) => app.bots.setToolGroupDecision(id, group, decision),
  update: drawView,
});

export interface AddBotPermissionRuleVariables {
  id: string;
  effect: BotPermissionRuleEffect;
  text: string;
}

export const useAddBotPermissionRule = mutation<
  BotPermissionsEntity,
  AddBotPermissionRuleVariables
>({
  queue: PERMISSION_WRITES,
  run: (app, { id, effect, text }) => app.bots.addPermissionRule(id, effect, text),
  update: drawView,
});

export interface DeleteBotPermissionRuleVariables {
  id: string;
  ruleId: string;
}

export const useDeleteBotPermissionRule = mutation<void, DeleteBotPermissionRuleVariables>({
  queue: PERMISSION_WRITES,
  run: (app, { id, ruleId }) => app.bots.removePermissionRule(id, ruleId),
  update: (queryClient, _data, { id }) =>
    queryClient.invalidateQueries({ queryKey: botsKeys.permissions(id) }),
});

export interface DeleteBotToolGrantVariables {
  id: string;
  grantId: string;
}

export const useDeleteBotToolGrant = mutation<void, DeleteBotToolGrantVariables>({
  queue: PERMISSION_WRITES,
  run: (app, { id, grantId }) => app.bots.removeToolGrant(id, grantId),
  update: (queryClient, _data, { id }) =>
    queryClient.invalidateQueries({ queryKey: botsKeys.permissions(id) }),
});
