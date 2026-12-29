import { BotGoalEntity } from '../../domain/follow-ups/bot-goal.entity';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';

/** What `set_goal` answers: the goal, what replaced it, and how continuations work. */
export function goalSetText(goal: BotGoalEntity, replaced: BotGoalEntity | null): string {
  const before = replaced ? ` It replaces your goal "${replaced.objective}".` : '';
  const budget =
    goal.tokenBudget === null
      ? ''
      : ` ${promptText('goals/tools.to-set-answer-pauses-once-turns', { tokenBudget: String(goal.tokenBudget) })}`;
  return promptText('goals/tools.to-set-answer-goal-set-after', {
    objective: goal.objective,
    before,
    budget,
  });
}
