import {
  BotAvatar,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
} from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/**
 * Which bot an `@` names, over the composer: each other bot of the workspace
 * that matches what was typed, its face, its name and what it is for, the
 * keyboard's place highlighted. A click picks one; the pointer press is kept
 * from the field, so the caret stays where it was.
 */
export function BotMentionMenu({
  bots,
  highlighted,
  onPick,
}: {
  bots: readonly BotEntity[];
  highlighted: number;
  onPick: (bot: BotEntity) => void;
}) {
  const { t } = useTranslation();
  return (
    <ComposerMenu
      aria-label={t('bots.chat.mention.menu')}
      className="absolute inset-x-0 bottom-full z-10 mb-2"
    >
      <ComposerMenuGroup label={t('bots.chat.mention.label')}>
        {bots.map((bot, index) => (
          <ComposerMenuItem
            key={bot.id}
            icon={<BotAvatar option={{ initials: bot.initials }} size={16} face={bot.face} />}
            description={bot.description || undefined}
            highlighted={index === highlighted}
            aria-label={t('bots.chat.mention.pick', { name: bot.name })}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(bot)}
          >
            {bot.name}
          </ComposerMenuItem>
        ))}
      </ComposerMenuGroup>
    </ComposerMenu>
  );
}
