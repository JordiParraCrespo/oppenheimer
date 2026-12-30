import { Injectable } from '@nestjs/common';
import {
  BOT_CHANNEL_ORIGINS,
  CHAT_EFFECT_SEQUENCE_MAX,
  CHAT_EFFECTS,
  chatEffectSequence,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { NOT_ON_A_GITHUB_ASK } from '../../domain/channels/bot-github-answer.policy';
import {
  EFFECT_SEQUENCES_PER_TURN,
  EFFECTS_PER_TURN,
} from '../../domain/messages/bot-effect.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import {
  type BotToolArea,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';

const playEffectInput = z.object({
  effect: z.enum(CHAT_EFFECTS).describe(promptText('core/tools-effects.play-effect-effect')),
});

const playEffectsInput = z.object({
  effects: z
    .array(z.enum(CHAT_EFFECTS))
    .min(2)
    .max(CHAT_EFFECT_SEQUENCE_MAX)
    .describe(
      promptText('core/tools-effects.play-effects-effects', { effects: CHAT_EFFECTS.join(', ') }),
    ),
});

/** The budget kinds the two tools count under. */
const ONE = 'play_effect';
const SEQUENCE = 'play_effects';

/**
 * `play_effect`: a bot plays an effect over its chat (confetti, fireworks,
 * bombs and the like), drawn by the console from the call's input as the step
 * lands live, so nothing is stored beyond the step itself. It reaches nothing
 * and never asks first. `play_effects` plays a sequence, one effect after
 * another, once a turn, for a person who asks for several or all of them;
 * `play_effect` alone keeps its cap for the effects a bot plays unasked.
 * Neither is offered where the reply goes out as text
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
          if (context.budget.overspent(SEQUENCE, EFFECT_SEQUENCES_PER_TURN)) {
            throw new BotToolRefusal(promptText('core/tools-effects.sequence-spent'));
          }
          if (!context.budget.take(ONE, EFFECTS_PER_TURN)) {
            throw new BotToolRefusal(
              promptText('core/tools-effects.effects-spent', {
                effectsPerTurn: String(EFFECTS_PER_TURN),
              }),
            );
          }
          return { content: promptText('core/tools-effects.played', { effect }) };
        },
      }),
      defineBotTool({
        name: 'play_effects',
        scope: 'bots:write',
        notOn: [...BOT_CHANNEL_ORIGINS, ...NOT_ON_A_GITHUB_ASK],
        description: promptText('core/tools-effects.play-effects', {
          sequencesPerTurn: String(EFFECT_SEQUENCES_PER_TURN),
        }),
        input: playEffectsInput,
        run: async ({ effects }, context) => {
          if (!context.budget.take(SEQUENCE, EFFECT_SEQUENCES_PER_TURN)) {
            throw new BotToolRefusal(promptText('core/tools-effects.sequence-spent'));
          }
          const played = chatEffectSequence(effects);
          return {
            content: promptText('core/tools-effects.played-sequence', {
              effects: played.join(', '),
            }),
          };
        },
      }),
    ];
  }
}
