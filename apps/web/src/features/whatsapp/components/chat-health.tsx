import { cn, dotVariants } from '@oppenheimer/design-system-web';
import type { WhatsappChatHealth } from '@oppenheimer/shared/schemas/whatsapp';
import { useTranslation } from 'react-i18next';

/** The dot each state reads as: a stop is the person's word, so it reads as blocked. */
const STATE = { unanswered: 'waiting', stopped: 'blocked' } as const;

/**
 * How an allowed chat stands, as a dot and a word inside the row's tag:
 * nothing while it is fine, so a long list shows only the chats that need
 * the owner's eye (answering-on-telegram-and-whatsapp.md §7.4).
 */
export function ChatHealth({ health }: { health: WhatsappChatHealth }) {
  const { t } = useTranslation();
  if (health === 'ok') return null;
  const state = STATE[health];
  return (
    <span className="inline-flex items-center gap-1.5" data-health={health}>
      <span aria-hidden className={cn(dotVariants({ state }))} />
      {t(`settings.whatsapp.chats.health.${health}`)}
    </span>
  );
}
