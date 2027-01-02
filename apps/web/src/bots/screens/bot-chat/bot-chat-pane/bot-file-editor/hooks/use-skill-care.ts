import type { BotSkillEntity, UpdateBotSkillInput } from '@oppenheimer/frontend-consumer';
import { useUpdateBotSkill } from '@oppenheimer/frontend-consumer/react';

/** What is said of a skill beside its text: who runs it, whether a tidy may touch it, and whether it is put away. */
export function useSkillCare(botId: string, skill: BotSkillEntity | null) {
  const update = useUpdateBotSkill();
  const picked: UpdateBotSkillInput = update.isPending ? update.variables : {};
  return {
    /** As picked, from the press. */
    userInvocable: picked.userInvocable ?? skill?.userInvocable ?? true,
    modelInvocable: picked.modelInvocable ?? skill?.modelInvocable ?? true,
    pinned: picked.pinned ?? skill?.pinned ?? false,
    archiving: picked.archived === true,
    restoring: picked.archived === false,
    busy: update.isPending,
    error: update.error,
    dismissError: update.reset,
    change: (change: UpdateBotSkillInput, onSaved?: () => void) => {
      if (!skill) return;
      update.mutate({ id: botId, skillId: skill.id, ...change }, { onSuccess: onSaved });
    },
  };
}
