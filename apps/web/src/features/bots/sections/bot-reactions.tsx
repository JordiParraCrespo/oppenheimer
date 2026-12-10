import { RadioGroup, RadioGroupCard } from '@oppenheimer/design-system-web';
import { BOT_REACTION_STYLE_EMOJI, BOT_REACTION_STYLES } from '@oppenheimer/shared/schemas/bot';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { EnergySword } from '@/features/bots/components/energy-sword';
import type { BotProfileControl } from '@/features/bots/forms/bot-profile-form';
import { drawsEnergySword } from '@/features/bots/lib/bot-reaction-style';

/** The radio value of no style: the everyday reactions. */
const EVERYDAY = 'everyday';

/** What the everyday card shows: the emoji a bot with no style reacts with. */
const EVERYDAY_EMOJI = ['👍', '❤️', '🎉', '😂'];

/**
 * The bot's reactions, a row of the Profile card under its face: a card per
 * style, its name over the emoji it reacts with (a Jedi's ⚔️ as its energy
 * sword), Everyday first for none. A pick changes the card's draft; the bot
 * reacts in the style once it is saved.
 */
export function BotReactions({
  control,
  pending,
}: {
  control: BotProfileControl;
  /** A save is in flight: the pick waits for it. */
  pending: boolean;
}) {
  const { t } = useTranslation();
  const { field } = useController({ control, name: 'reactionStyle' });

  return (
    <div className="flex flex-col gap-3 border-t border-border-subtle px-5 py-5">
      <span id="bot-reactions-label" className="text-[14px] font-medium">
        {t('bots.settings.profile.reactions')}
      </span>
      <RadioGroup
        aria-labelledby="bot-reactions-label"
        columns={3}
        value={field.value ?? EVERYDAY}
        onValueChange={(value) =>
          field.onChange(BOT_REACTION_STYLES.find((style) => style === value) ?? null)
        }
        disabled={pending}
      >
        <RadioGroupCard
          value={EVERYDAY}
          label={t('bots.settings.profile.reactionStyles.everyday')}
          description={
            <span className="text-[15px] tracking-wide">{EVERYDAY_EMOJI.join(' ')}</span>
          }
          disabled={pending}
        />
        {BOT_REACTION_STYLES.map((style) => (
          <RadioGroupCard
            key={style}
            value={style}
            label={t(`bots.settings.profile.reactionStyles.${style}`)}
            description={
              <span className="flex items-center gap-1 text-[15px]">
                {BOT_REACTION_STYLE_EMOJI[style].map((emoji) => (
                  <span key={emoji} className="inline-flex">
                    {drawsEnergySword(style, emoji) ? <EnergySword /> : emoji}
                  </span>
                ))}
              </span>
            }
            disabled={pending}
          />
        ))}
      </RadioGroup>
    </div>
  );
}
