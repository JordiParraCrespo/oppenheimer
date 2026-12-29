import { BotCharacterPicker } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { BOT_CHARACTERS } from '@oppenheimer/shared/schemas/bot';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { BotProfileControl } from './bot-profile-form';

/**
 * The bot's character, a row of the Profile card: the one it is over its name,
 * then the eight. A pick changes the card's draft; the sidebar and the chat
 * follow once it is saved.
 */
export function BotCharacter({
  bot,
  control,
  pending,
}: {
  bot: Pick<BotEntity, 'initials' | 'name'>;
  control: BotProfileControl;
  /** A save is in flight: the pick waits for it. */
  pending: boolean;
}) {
  const { t } = useTranslation();
  const { field } = useController({ control, name: 'avatarColor' });

  return (
    <div className="border-t border-border-subtle px-5 py-5">
      <BotCharacterPicker
        value={field.value}
        onValueChange={field.onChange}
        disabled={pending}
        initials={bot.initials}
        name={bot.name}
        label={t('bots.settings.profile.character')}
        characterNames={BOT_CHARACTERS}
      />
    </div>
  );
}
