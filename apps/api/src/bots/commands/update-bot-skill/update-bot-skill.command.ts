import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotAuthor } from '@oppenheimer/shared';
import type { BotSkillChange } from '../../domain/skills/bot-skill.entity';

export class UpdateBotSkillCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly skillId: string;
  readonly change: BotSkillChange;
  /** Who changes it: a person in Settings (the default), or the bot through `save_skill`. */
  readonly author?: BotAuthor;
  /**
   * The body and author (and pin, when given) the writer read: the change is
   * made only if the skill still holds them, else `SKILL_NOT_FOUND` (the skill as read is
   * gone). For a writer nobody watches, so it never writes over a person's
   * edit made since. `unusedSince`: and only if nothing used the skill at or
   * after that instant, so a skill a turn just used is not archived as unused.
   */
  readonly expected?: { body: string; source: BotAuthor; pinned?: boolean; unusedSince?: Date };

  constructor(props: CommandProps<UpdateBotSkillCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.skillId = props.skillId;
    this.change = props.change;
    this.author = props.author;
    this.expected = props.expected;
  }
}
