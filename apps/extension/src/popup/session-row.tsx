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

function matched(text: string, term: string) {
  if (!term) return text;
  const folded = text.toLowerCase();
  const index = folded.indexOf(term);
  if (index < 0) return text;
  let start = index;
  let end = index + term.length;
  // Lowercasing can expand a character such as İ. Map the match to whole original characters.
  if (folded.length !== text.length) {
    let offset = 0;
    let original = 0;
    for (const char of text) {
      const next = offset + char.toLowerCase().length;
      if (offset <= index && index < next) start = original;
      original += char.length;
      if (next >= index + term.length) {
        end = original;
        break;
      }
      offset = next;
    }
  }
  return (
    <>
      {text.slice(0, start)}
      <mark className="bg-warning-surface text-fg">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

export function SessionRow({
  session,
  now,
  term,
}: {
  term: string;
  session: TrackedSession;
  now: number;
}) {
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
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-sm p-3 focus-visible:outline-2 focus-visible:outline-primary"
        title={[session.title, summary, session.repo].filter(Boolean).join('\n')}
        href={sessionUrl(session.id)}
      >
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-sm ${tone}`}>
          <Icon className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={`wrap-anywhere font-semibold text-fg text-operate group-focus-visible:whitespace-normal group-hover:whitespace-normal ${term ? '' : 'truncate'}`}
          >
            {matched(session.title, term)}
          </span>
          <span className="truncate font-normal text-xs text-fg-muted group-focus-visible:whitespace-normal group-hover:whitespace-normal wrap-anywhere">
            {summary}
          </span>
          {session.repo && (
            <span className="wrap-anywhere text-xs text-fg-muted">
              {matched(session.repo, term)}
            </span>
          )}
        </span>
        <span className="figures shrink-0 font-normal text-xs text-fg-subtle">
          {elapsed === 'now' ? t('row.now') : elapsed}
        </span>
      </a>
      <TeleportButton sessionId={session.id} />
    </li>
  );
}
