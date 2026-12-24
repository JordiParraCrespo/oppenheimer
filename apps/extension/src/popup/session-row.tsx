import { InboxItem } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { reasonText } from '@/i18n/translator';
import { sessionUrl } from '@/sessions/links';
import type { TrackedSession } from '@/sessions/session';
import { age } from './age';
import { TeleportButton } from './teleport-button';

/**
 * `text` with every case-insensitive occurrence of `term` (already
 * lowercased) in a `<mark>`. Lowercasing can lengthen a character (`İ` is two
 * code units lowercased), so each match is mapped back to whole characters
 * of the original before it is cut.
 */
export function highlight(text: string, term: string): ReactNode {
  if (!term) return text;
  let folded = '';
  // For each unit of `folded`: where the original character it came from starts and ends.
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const lower = char.toLowerCase();
    for (let i = 0; i < lower.length; i++) {
      starts.push(at);
      ends.push(at + char.length);
    }
    folded += lower;
    at += char.length;
  }

  const parts: ReactNode[] = [];
  let cut = 0;
  let from = folded.indexOf(term);
  while (from >= 0) {
    const start = starts[from] ?? text.length;
    const end = ends[from + term.length - 1] ?? text.length;
    if (start >= cut) {
      parts.push(text.slice(cut, start));
      parts.push(
        <mark key={start} className="bg-warning-surface text-fg">
          {text.slice(start, end)}
        </mark>,
      );
      cut = end;
    }
    from = folded.indexOf(term, from + term.length);
  }
  if (parts.length === 0) return text;
  parts.push(text.slice(cut));
  return parts;
}

/**
 * One session, as the Inbox draws an item: its title, what it is doing or
 * asks of you under it, and its repository. One waiting on an answer is
 * unread (the dot, and the title in semibold); a failed one says so before
 * its reason. The row opens the session on claude.ai/code; its terminal
 * button, on hover or focus, copies `claude --teleport <id>`.
 */
export function SessionRow({
  session,
  now,
  term,
}: {
  session: TrackedSession;
  now: number;
  /** The search, lowercased: its matches in the title and repository are marked. */
  term: string;
}) {
  const { t } = useTranslation();
  const elapsed = age(session.updatedAt, now);
  const reason = reasonText(t, session.reason);
  const state = t(`state.${session.state}`);
  const summary = session.state === 'failed' && reason ? `${state} · ${reason}` : (reason ?? state);

  return (
    <InboxItem
      sender={highlight(session.title, term)}
      title={summary}
      preview={session.repo ? highlight(session.repo, term) : undefined}
      meta={elapsed === 'now' ? t('row.now') : elapsed}
      unread={session.state === 'needs-input'}
      // A search unclips the row's lines, so a match past the cut shows; the
      // link's tooltip carries them in full otherwise.
      className={term ? '[&>span]:wrap-anywhere [&>span]:whitespace-normal' : undefined}
      render={
        <a
          href={sessionUrl(session.id)}
          target="_blank"
          rel="noreferrer"
          title={[session.title, summary, session.repo].filter(Boolean).join('\n')}
        />
      }
      nativeButton={false}
      action={<TeleportButton sessionId={session.id} />}
    />
  );
}
