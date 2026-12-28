import { InboxItem, InboxList } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

const ITEMS = [
  { title: 'session', ask: 'sessionAsk', age: '2m', unread: true },
  { title: 'pull', ask: 'pullAsk', age: '18m', unread: true },
  { title: 'run', ask: 'runAsk', age: '3h', unread: false },
] as const;

/** The Inbox's list, with one of each thing that waits on a person. */
export function LandingInbox() {
  const { t } = useTranslation();

  return (
    <div
      inert
      className="flex h-96 flex-col justify-center rounded-xl bg-hover-surface p-5 text-fg"
    >
      <div className="rounded-lg bg-card p-2 shadow-popover">
        <p className="px-2.5 pt-2 pb-1 text-body font-medium">
          {t('public.landing.example.inbox.title')}
        </p>
        <InboxList>
          {ITEMS.map(({ title, ask, age, unread }) => (
            <InboxItem
              key={title}
              sender={t(`public.landing.example.inbox.${title}`)}
              title={t(`public.landing.example.inbox.${ask}`)}
              meta={age}
              unread={unread}
            />
          ))}
        </InboxList>
      </div>
    </div>
  );
}
