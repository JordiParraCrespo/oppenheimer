import { Injectable } from '@nestjs/common';
import { BOT_CHANNEL_ORIGINS, CHAT_EFFECTS } from '@oppenheimer/shared';
import { z } from 'zod/v4';
import { EFFECTS_PER_TURN } from '../domain/bot-effect.policy';
import { NOT_ON_A_GITHUB_ASK } from '../domain/bot-github-ask.policy';
import { promptText } from '../domain/bot-prompt-text.policy';
import {
  type BotToolArea,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from './bot-tool.factory';

const playEffectInput = z.object({
  effect: z.enum(CHAT_EFFECTS).describe(promptText('core/tools-effects.play-effect-effect')),
});

/**
 * `play_effect`: a bot plays an effect over its chat (confetti, fireworks,
 * bombs and the like), drawn by the console from the call's input as the step
 * lands live, so nothing is stored beyond the step itself. It reaches nothing
 * and never asks first. It is not offered where the reply goes out as text
 * (Telegram, WhatsApp, Slack, a GitHub comment): nothing plays it there.
 */
@Injectable()
export class BotEffectToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'self' as const;

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'play_effect',
        scope: 'bots:write',
        notOn: [...BOT_CHANNEL_ORIGINS, ...NOT_ON_A_GITHUB_ASK],
        description: promptText('core/tools-effects.play-effect', {
          effectsPerTurn: String(EFFECTS_PER_TURN),
        }),
        input: playEffectInput,
        run: async ({ effect }, context) => {
          if (!context.budget.take('play_effect', EFFECTS_PER_TURN)) {
            throw new BotToolRefusal(
              promptText('core/tools-effects.effects-spent', {
                effectsPerTurn: String(EFFECTS_PER_TURN),
              }),
            );
          }
          return { content: promptText('core/tools-effects.played', { effect }) };
        },
      }),
    ];
  }
}
