import {
  Activity,
  CircleAlert,
  CircleCheck,
  CirclePause,
  MessageSquareMore,
} from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { reasonText } from '@/i18n/translator';
import { sessionUrl } from '@/sessions/links';
import type { TrackedSession } from '@/sessions/session';
import { age } from './age';
import { TeleportButton } from './teleport-button';

const statuses = {
  'needs-input': { Icon: MessageSquareMore, tone: 'bg-warning-surface text-warning' },
  failed: { Icon: CircleAlert, tone: 'bg-danger-surface text-danger' },
  running: { Icon: Activity, tone: 'bg-success-surface text-success' },
  done: { Icon: CircleCheck, tone: 'bg-control text-fg-muted' },
  stopped: { Icon: CirclePause, tone: 'bg-control text-fg-muted' },
};

export function SessionRow({ session, now }: { session: TrackedSession; now: number }) {
  const { t } = useTranslation();
  const { Icon, tone } = statuses[session.state];
  const elapsed = age(session.updatedAt, now);
  const reason = reasonText(t, session.reason);
  const state = t(`state.${session.state}`);
  const summary = session.state === 'failed' && reason ? `${state} · ${reason}` : (reason ?? state);
  return (
    <li className="flex items-center gap-1 pr-2 hover:bg-hover-surface">
      <a
        target="_blank"
        rel="noreferrer"
        className="flex min-w-0 flex-1 items-center gap-3 rounded-sm p-3 focus-visible:outline-2 focus-visible:outline-primary"
        title={[session.title, summary, session.repo].filter(Boolean).join('\n')}
        href={sessionUrl(session.id)}
      >
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-sm ${tone}`}>
          <Icon className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-semibold text-fg text-operate">{session.title}</span>
          <span className="truncate font-normal text-xs text-fg-muted">
            {summary}
            {session.repo && ` · ${session.repo}`}
          </span>
        </span>
        <span className="figures shrink-0 font-normal text-xs text-fg-subtle">
          {elapsed === 'now' ? t('row.now') : elapsed}
        </span>
      </a>
      <TeleportButton sessionId={session.id} />
    </li>
  );
}
