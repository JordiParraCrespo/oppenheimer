import type { BotId } from '@oppenheimer/shared';

/**
 * The structured record of a curation's write the skill refused. It names the
 * skill by its id: its name and its steps are the owner's words.
 */
export interface SkillCurationWriteRefusedLog {
  message: 'A skill curation write was refused';
  botId: BotId;
  skillId: string;
}

export function skillCurationWriteRefusedLog(fields: {
  botId: BotId;
  skillId: string;
}): SkillCurationWriteRefusedLog {
  return {
    message: 'A skill curation write was refused',
    botId: fields.botId,
    skillId: fields.skillId,
  };
}
