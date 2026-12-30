import { ApprovalPanel, Button, QuestionOwnAnswer } from '@oppenheimer/design-system-web';
import {
  type ChatPendingPermission,
  type PermissionChoice,
  permissionChoices,
  riskyCommand,
} from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatPermissionDetail } from './chat-permission-detail';
import { permissionRow, permissionStatus, permissionTitle } from './lib/permission-copy';

/**
 * The permission the agent stopped on, answered where the composer was:
 * what it would do (the command, the file and its diff, the tool), then
 * Allow once, Always allow where the agent offers it (in its own words for
 * what it would stop asking about) and Deny. Focus lands on Allow once as
 * the card appears, unless the person is writing in a field, so 1, 2, 3 pick a row, Enter takes the one focused and
 * Escape denies (or goes back, where that is all the dialog offers), as in the
 * agent's terminal. Deny with a note opens a field
 * for what the agent should do instead. A command that can delete or
 * overwrite work says so over it, a hint and not a gate.
 *
 * `picked` is the row already chosen, by the dialog's option: the card holds
 * it marked and says where the answer stands until the transcript moves on.
 * `onAnswer` says whether the answer was taken; when it was not, or `picked` is
 * taken back later, the card stays to be answered again.
 */
export function ChatPermissionCard({
  pending,
  agentName,
  picked,
  opening = false,
  onAnswer,
}: {
  pending: ChatPendingPermission;
  /** Who asks, named in the card's lines ("Claude Code"). */
  agentName: string;
  picked: number | null;
  /** The dialog is still closed in the terminal, so an answer is on its way and not given. */
  opening?: boolean;
  onAnswer: (option: number, note: string | null) => boolean;
}) {
  const { t } = useTranslation();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const { call, prompt } = pending;
  const choices = permissionChoices(prompt);
  const refusal = choices.find((choice) => choice.kind === 'deny') ?? null;
  const dismissal = refusal ?? choices.find((choice) => choice.kind === 'back');
  const answered = picked !== null;
  const writing = noting && !answered;
  // With no call to read it off, each line the dialog says, past its `$`.
  const commands = call ? [call.kind === 'command' ? call.target : null] : prompt.detail;
  const caution = commands.some((said) => riskyCommand(said?.replace(/^\$\s/, '') ?? ''));

  // The row the answer is on, or the refusal a note is being written for.
  const markedOption = picked ?? (noting ? refusal?.option : undefined);
  const marked = choices.findIndex((choice) => choice.option === markedOption);

  function choose(choice: PermissionChoice | undefined, words: string | null = null) {
    if (!choice || answered) return;
    onAnswer(choice.option, words);
  }

  return (
    <ApprovalPanel
      autoFocus
      // It stands in the composer's place, so it may take the room kept for one: every row in sight on a short window.
      className="max-h-[max(16rem,calc(100dvh-7rem))] motion-safe:animate-appear"
      header={call?.label ?? prompt.head}
      title={permissionTitle(pending, t)}
      detail={<ChatPermissionDetail pending={pending} />}
      caution={caution ? t('sessions.chat.permission.caution') : null}
      choices={choices.map((choice) => permissionRow(choice, agentName, t))}
      picked={marked}
      disabled={answered || noting}
      onChoose={(index) => choose(choices[index])}
      onDismiss={() => choose(dismissal)}
      foot={
        writing && refusal ? (
          <div className="flex w-full flex-col gap-2">
            <QuestionOwnAnswer
              autoFocus
              value={note}
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setNoting(false);
                } else if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  if (note.trim()) choose(refusal, note);
                }
              }}
              placeholder={t('sessions.chat.permission.note', { agent: agentName })}
              aria-label={t('sessions.chat.permission.noteLabel', { agent: agentName })}
            />
            <div className="flex items-center gap-2">
              <span className="flex-1">{t('sessions.chat.permission.noteHint')}</span>
              <Button variant="ghost" size="sm" onClick={() => setNoting(false)}>
                {t('sessions.chat.permission.back')}
              </Button>
              <Button size="sm" disabled={!note.trim()} onClick={() => choose(refusal, note)}>
                {t('sessions.chat.permission.sendNote')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <span className="flex-1" aria-live="polite">
              {permissionStatus({ choices, picked, opening, agent: agentName }, t)}
            </span>
            {refusal && !answered ? (
              <Button variant="ghost" size="sm" onClick={() => setNoting(true)}>
                {t('sessions.chat.permission.withNote')}
              </Button>
            ) : null}
          </>
        )
      }
    />
  );
}
