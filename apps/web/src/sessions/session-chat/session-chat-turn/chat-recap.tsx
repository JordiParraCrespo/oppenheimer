import { ChatMarker } from '@oppenheimer/design-system-web';
import { ScrollText } from '@oppenheimer/design-system-web/icons';
import { Markdown } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Where the work stood, as Claude Code summed it up on its own or for `/recap`: a note like the turn's others, whose links open.
 */
export function ChatRecap({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <ChatMarker
      icon={<ScrollText />}
      // Several lines long, so its glyph sits on the first.
      className="items-start wrap-anywhere [&_a]:text-link [&>svg]:mt-0.75"
    >
      <Markdown source={`**${t('sessions.chat.recap')}** ${text}`} />
    </ChatMarker>
  );
}
