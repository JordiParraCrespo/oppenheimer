import { BOT_THEMED_REACTIONS } from '@oppenheimer/shared';
import { promptText } from './bot-prompt-text.policy';

/**
 * The `react` tool's description, as the model reads it: the everyday
 * reactions, then each themed set by name (`Jedi ⚔️ 🌌 ✨ 🪐 🌠; Iron Man …`).
 */
export function reactToolDescription(): string {
  const themed = Object.entries(BOT_THEMED_REACTIONS)
    .map(([theme, emoji]) => `${theme} ${emoji.join(' ')}`)
    .join('; ');
  return promptText('core/tools-self.react', { themed });
}
