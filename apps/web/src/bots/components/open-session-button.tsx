import { Button } from '@oppenheimer/design-system-web';
import { ArrowUpRight } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { useSessionLink } from '../hooks/use-session-beside';

/**
 * Open session, at the end of a line that already names the session or the
 * call that started or showed it: beside the chat where it can be (`useSessionLink`),
 * else in a new tab, which the arrow says.
 */
export function OpenSessionButton({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const { link, beside } = useSessionLink(sessionId);
  return (
    <Button variant="ghost" size="xs" nativeButton={false} render={<a {...link} />}>
      {t('bots.chat.openSession')}
      {beside ? null : <ArrowUpRight />}
    </Button>
  );
}
