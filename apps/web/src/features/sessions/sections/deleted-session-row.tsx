import { SessionItem } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { compactAge } from '@oppenheimer/frontend-web';
import { Link, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * One closed session: its name and how long since it was last active, a link
 * to its page, which says it was deleted. No menu: there is nothing left on
 * its host to act on. It subscribes to one boolean for being the open
 * session, as a live row does.
 */
export function DeletedSessionRow({ session, now }: { session: SessionEntity; now: number }) {
  const { t } = useTranslation();
  const active = useRouterState({
    select: (state) => state.location.pathname === `/sessions/${session.id}`,
  });
  const age = compactAge(session.lastEventAt ?? session.createdAt, now);
  return (
    <SessionItem
      name={session.name}
      age={age ? t(`common.relative.${age.unit}`, { count: age.count }) : undefined}
      active={active}
      render={<Link to="/sessions/$sessionId" params={{ sessionId: session.id }} />}
    />
  );
}
