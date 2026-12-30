import { ApprovalPanel } from '@oppenheimer/design-system-web';
import { approvalDecisionLooks, type BotApprovalEntity } from '@oppenheimer/frontend-consumer';
import { useDecideBotApproval, useVoiceDictation } from '@oppenheimer/frontend-consumer/react';
import { ChatMailMessage, ChatMailSendNote, ErrorAlert } from '@oppenheimer/frontend-web';
import type { BotApprovalDecision } from '@oppenheimer/shared/schemas/bot';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApprovalNoteForm } from './approval-note-form';
import { ApprovalRequestDetails } from './approval-request-details';
import { type ApprovalKeysFrom, useApprovalShortcuts } from './hooks/use-approval-shortcuts';

/**
 * The one call a bot waits on, in words, in the shape of the questions a bot
 * asks (`BotQuestionCard`), with the decisions the API offers for it, in its
 * order, each on its key: Approve runs it once, as you; Always allow for … and
 * Always allow leave the yes standing for what it acts on, or for the tool,
 * where the card offers them (never for a merge). Deny opens a note for what to
 * do instead, and the bot carries on from it; Deny and stop ends the turn with
 * no turn back.
 */
export function PendingApproval({
  botId,
  name,
  keysFrom,
  approval,
  onNoting,
  onRefused,
}: {
  botId: string;
  name: string;
  keysFrom: ApprovalKeysFrom;
  approval: BotApprovalEntity;
  /** The note of a refusal was opened, or was sent or left. */
  onNoting: (noting: boolean) => void;
  /** The API took no decision: someone else may have settled the card (a second tab, a new message). */
  onRefused: () => void;
}) {
  const { t } = useTranslation();
  const decide = useDecideBotApproval({ onError: onRefused });
  const card = useRef<HTMLDivElement>(null);
  const [denying, setDenying] = useState(false);
  const voice = useVoiceDictation();
  const looks = approvalDecisionLooks(approval.details.decisions);
  const inFlight = decide.isPending ? (decide.variables?.decision ?? null) : null;
  const decided = inFlight ?? (denying ? 'deny' : null);
  const marked = looks.findIndex((look) => look.decision === decided);
  const going = inFlight === 'stop' ? 'stopping' : 'approving';

  const writeNote = (open: boolean) => {
    setDenying(open);
    onNoting(open);
  };
  const answer = (decision: BotApprovalDecision, note?: string) => {
    onNoting(false);
    decide.mutate(
      { id: botId, approvalId: approval.id, decision, note },
      // A refused note stays open, to be sent again.
      { onSuccess: () => setDenying(false), onError: () => onNoting(decision === 'deny') },
    );
  };
  const pick = (decision: BotApprovalDecision) =>
    decision === 'deny' ? writeNote(true) : answer(decision);
  useApprovalShortcuts(looks, decided === null, keysFrom === 'card' ? card : null, pick);

  return (
    <div ref={card} className="flex flex-col gap-2">
      <ApprovalPanel
        aria-label={t('bots.chat.approval.needsInput')}
        header={t('bots.chat.approval.title', { name })}
        end={approval.tool}
        title={<span className="whitespace-pre-wrap">{approval.summary}</span>}
        detail={
          <>
            {approval.mail ? (
              <ChatMailMessage mail={approval.mail}>
                <ChatMailSendNote mail={approval.mail} />
              </ChatMailMessage>
            ) : null}
            <ApprovalRequestDetails details={approval.details} />
          </>
        }
        choices={looks.map((look) => ({
          label: t(`bots.chat.approval.${look.label}`, { subject: approval.details.subjectLabel }),
          description: look.hint ? t(`bots.chat.approval.${look.hint}`, { name }) : undefined,
          shortcut: look.shortcut.toUpperCase(),
        }))}
        picked={marked}
        disabled={decided !== null}
        onChoose={(index) => {
          const look = looks[index];
          if (look) pick(look.decision);
        }}
        foot={
          denying ? (
            <ApprovalNoteForm
              name={name}
              voice={voice}
              isPending={decide.isPending}
              onSubmit={({ note }) => answer('deny', note)}
              onCancel={() => writeNote(false)}
            />
          ) : (
            <span className="flex-1" aria-live="polite">
              {inFlight
                ? t(`bots.chat.approval.${going}`)
                : t('bots.chat.approval.detail', { name })}
            </span>
          )
        }
      />
      <ErrorAlert
        error={decide.error}
        fallback={t('bots.chat.approval.failed')}
        onDismiss={() => decide.reset()}
      />
    </div>
  );
}
