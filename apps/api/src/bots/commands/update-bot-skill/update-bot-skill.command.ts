import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotAuthor, BotId } from '@oppenheimer/shared';
import type { BotSkillExpected } from '../../database/bot-skill.repository.port';
import type { BotSkillChange } from '../../domain/skills/bot-skill.entity';

export class UpdateBotSkillCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly skillId: string;
  readonly change: BotSkillChange;
  /** Who changes it: a person in the console (the default), or the bot through `save_skill`. */
  readonly author?: BotAuthor;
  /**
   * For a writer nobody watches, so it never writes over a person's edit made
   * since: the change is made only if the skill still holds this, else a
   * `VersionConflictException`.
   */
  readonly expected?: Omit<BotSkillExpected, 'revision'>;
  /**
   * The revision a person edited it over: its words are not written over newer
   * ones, and the refusal names the revision it is at.
   */
  readonly baseRevision?: number;

  constructor(props: CommandProps<UpdateBotSkillCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.skillId = props.skillId;
    this.change = props.change;
    this.author = props.author;
    this.expected = props.expected;
    this.baseRevision = props.baseRevision;
  }
}
