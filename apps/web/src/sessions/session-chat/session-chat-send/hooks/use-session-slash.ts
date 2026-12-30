import { useCommandMenu, useFieldCaret } from '@oppenheimer/frontend-web';
import type { ChatCommand } from '@oppenheimer/shared/protocol';
import { useTranslation } from 'react-i18next';
import { insertCommand, sessionSlashQuery, sessionSlashRows } from '../lib/slash-commands';

/**
 * The composer's `/` menu, for an agent whose commands it knows (`commands`,
 * null for none): while a command is being typed before the caret, at the
 * start of the draft or after a space in it, the project's skills and commands
 * that match open over the box, and Claude Code's own commands too when it
 * starts the draft. Up and Down move, Tab (or Enter, at the start of the
 * draft) writes `/<name> ` in its place for its input to follow, Escape closes
 * it for that draft. `track` goes on the box, which says where the caret is.
 */
export function useSessionSlash({
  draft,
  setDraft,
  commands,
}: {
  draft: string;
  setDraft: (next: string) => void;
  commands: readonly ChatCommand[] | null;
}) {
  const { t } = useTranslation();
  const field = useFieldCaret();
  const typed = commands ? sessionSlashQuery(draft, field.caret) : null;
  const menu = useCommandMenu({
    draft,
    query: typed?.query ?? null,
    rowsFor: (query) =>
      sessionSlashRows({ query, leading: typed?.leading ?? true }, commands ?? [], (key) => t(key)),
    onPick: (command) => {
      if (!typed || field.caret === null) return;
      const next = insertCommand(draft, { start: typed.start, caret: field.caret }, command.name);
      setDraft(next.text);
      field.place(next.caret);
    },
    // Mid-sentence a `/word` may be a path (`logs in /tmp`): Enter still sends, Tab picks.
    enterPicks: typed?.leading ?? true,
  });
  return { menu, track: field.track };
}
