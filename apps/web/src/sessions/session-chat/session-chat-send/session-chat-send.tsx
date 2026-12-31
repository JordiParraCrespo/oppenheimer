import {
  type AnswerDropped,
  type SessionChat as Chat,
  chatVocabulary,
  holdsQueue,
  latestContext,
  latestModel,
  latestTodos,
  modelName,
  offeredSuggestion,
  pendingPermission,
  pendingQuestion,
  type SessionAgent,
  sessionAgentLabel,
} from '@oppenheimer/frontend-consumer';
import { useVoiceDictation } from '@oppenheimer/frontend-consumer/react';
import { ChatQuestionPicker, ErrorAlert, type QuestionCardId } from '@oppenheimer/frontend-web';
import { filesNeedTextOf } from '@oppenheimer/shared/agents';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HeldFile } from '../../hooks/use-held-files';
import { useChatState } from '../../hooks/use-session-chat';
import type { FileHandOff } from '../../lib/file-hand-off';
import { isPictureFile } from '../../lib/session-files';
import type { UnsentFiles } from '../../lib/unsent-files';
import { ChatFeedbackDraftCard } from './chat-feedback-draft';
import { ChatPermissionCard } from './chat-permission-card';
import { ChatTerminalWaitCard } from './chat-terminal-wait-card';
import type { ChatSendResult } from './hooks/use-chat-message';
import { usePermissionAnswer } from './hooks/use-permission-answer';
import { useTerminalWait } from './hooks/use-terminal-wait';
import { pasteFiles } from './lib/paste-files';
import { SessionChatComposer } from './session-chat-composer';

/**
 * Where the chat's messages leave: the composer, fed the agent's state, and
 * the way a message reaches the agent. Its files go first, one after
 * another, each pasted into the agent's prompt by the host (`upload`), then
 * the words and Enter (`SessionChat.send`), so the agent takes them as one
 * message, the way it would from its own terminal. None goes while the agent
 * asks something, and they go again when it comes to (`pasteFiles`). The first file that does
 * not arrive stops the send: it and the rest stay in the composer with the
 * words, the failure is said above it, and nothing is submitted. A reader
 * with no `upload` (a guest on a shared link) sends words only.
 *
 * Words sent while the agent works, starts, asks something or takes files, or
 * right after another message, wait in the chat's queue (`SessionChat.post`) and go once it
 * is free; the composer shows them.
 *
 * While the agent is stopped on questions (`pendingQuestion`), its picker
 * holds the terminal's input, so they are answered here instead of a
 * message: `ChatQuestionPicker` takes the composer's place, and the
 * composer stays mounted under it, keeping a half-written draft and its
 * files for when the agent goes on. What is answered and not sent is kept
 * for the session, as the draft is.
 *
 * While it waits on a permission (`pendingPermission`: the dialog on the
 * terminal, and the call with no result it asks about), `ChatPermissionCard`
 * takes the composer's place the same way. Once answered it stays, its pick
 * marked, until the transcript gives that call its result or a moment after
 * the dialog left the terminal (`usePermissionAnswer`). An answer that did
 * not go through after all is let go of, and the card asks again (`giveAnswer`).
 *
 * While it waits on anything else (`waitingSince`, or a question its screen
 * ends on, `asking`, with no card of the two above), `ChatTerminalWaitCard`
 * takes the composer's place and leads to the terminal (`useTerminalWait`), or
 * back to the composer: the host reads some waits off the agent's screen and
 * can take its words for one.
 */
export function SessionChatSend({
  chat,
  agent,
  sessionId,
  files,
  unsent,
  upload,
  hostCommands = false,
  coming = false,
  waitingSince = null,
  onOpenTerminal,
  onSent,
}: {
  chat: Chat;
  /** Whose conversation it is, named on the composer; none for a guest. */
  agent: SessionAgent | null;
  /**
   * The reader's own session: a message or an answer half-written to it is
   * kept on this device while they are away. None for a guest.
   */
  sessionId?: string;
  /** The pane's hand-off of the files it catches, when this reader can send files. */
  files?: FileHandOff;
  /** The files the pane keeps while its session has no chat on the page. */
  unsent?: UnsentFiles;
  /** Puts one file in the agent's prompt; resolves once the host has pasted its path. */
  upload?: (file: File) => Promise<void>;
  /**
   * The agent runs on a host, which names the project's slash commands: the
   * composer offers a `/` menu for a Claude Code session. A cloud session's
   * replies take none.
   */
  hostCommands?: boolean;
  /** Nothing takes a message yet: the chat, or the session's terminal, is on its way. */
  coming?: boolean;
  /** Since when the host says the agent waits on the person; null while it does not. */
  waitingSince?: Date | null;
  /** Shows the session's terminal, where Claude Code's own review of a drafted report opens. */
  onOpenTerminal?: () => void;
  onSent: () => void;
}) {
  const { t } = useTranslation();
  const state = useChatState(chat);
  const voice = useVoiceDictation(() => chatVocabulary(chat.snapshot().turns));
  const [failure, setFailure] = useState<Error | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  // Why the keys did not go through, and what was asked then: said while that still stands, but for `gone`.
  const [dropped, setDropped] = useState<{ why: AnswerDropped; asked: string | null } | null>(null);
  // Sent before anything could take it: said until something does.
  const [early, setEarly] = useState(false);
  const tooEarly = early && coming ? t('sessions.chat.loading.sendLater') : null;
  const last = state.turns.at(-1);
  const live = agent ? pendingPermission(last, state.permission) : null;
  const answer = usePermissionAnswer(last, live);
  const permission = agent ? answer.permission : null;
  // The dialog on screen first: it would take the keys that answer the question.
  const question = permission ? null : pendingQuestion(last);
  const asked = permission
    ? `${permission.prompt.id}:${permission.call?.id ?? ''}`
    : (question?.id ?? last?.id ?? null);
  const why = dropped?.asked === asked ? dropped?.why : undefined;
  const notOpened =
    why === 'closed' && state.asking === 'held' ? t('sessions.chat.question.closed') : null;
  const notTaken = why === 'lost' || why === 'cramped' ? t(`sessions.chat.question.${why}`) : null;
  const notStopped = why === 'silent' && last?.working ? t('sessions.chat.stopNotHeard') : null;
  const questionCard: QuestionCardId | undefined =
    question && sessionId ? { chatId: sessionId, cardId: question.id } : undefined;
  const carded = question !== null || permission !== null;
  const wait = useTerminalWait(
    state.loading ? null : waitingSince,
    carded,
    state.asking !== null && !state.loading,
  );
  const elsewhere =
    wait.told && agent && onOpenTerminal
      ? { agent, onOpenTerminal, onDismiss: wait.dismiss }
      : null;
  const blocked = carded || elsewhere !== null;

  function deliver(text: string, files: readonly File[]): ChatSendResult {
    // Words alone wait their turn while the agent works; with files, they
    // follow the paths the host already pasted, which cannot wait.
    const went =
      files.length > 0
        ? chat.send(text, { files: files.length, images: files.filter(isPictureFile) })
        : chat.post(text);
    // No terminal to type into (its pane went, or the session stopped): words and files are kept.
    if (!went) return { sent: false, landed: [] };
    onSent();
    return { sent: true };
  }

  /**
   * Presses keys on what the agent asks: `keys` says whether they went, and
   * calls back when they did not after all, or were not all taken, and why,
   * which is said unless what was asked is gone.
   * Words left in the terminal are what keeps a question closed (`notOpened`).
   */
  function press(
    keys: (dropped: (why: AnswerDropped) => void) => boolean,
    onDropped?: () => void,
  ): boolean {
    setRefusal(null);
    setDropped(null);
    const went = keys((why) => {
      onDropped?.();
      setDropped({ why, asked });
    });
    const { asking, answering } = chat.snapshot();
    if (!went && asking === 'held' && !answering) setDropped({ why: 'closed', asked });
    return went;
  }

  /** Answers the card's question (`press`), and takes the chat to where the agent goes on. */
  function giveAnswer(
    keys: (dropped: (why: AnswerDropped) => void) => boolean,
    onDropped: () => void,
  ): boolean {
    const went = press(keys, onDropped);
    if (went) onSent();
    return went;
  }

  async function send(text: string, held: HeldFile[]): Promise<ChatSendResult> {
    setFailure(null);
    setRefusal(null);
    // Input typed before the host opened the terminal is lost: it stays in the field.
    if (coming) {
      setEarly(true);
      return { sent: false, landed: [] };
    }
    // Kept, files and all: the agent would leave them in its prompt, unsent.
    if (held.length > 0 && text.trim() === '' && agent && filesNeedTextOf(agent)) {
      setRefusal(t('sessions.session.file.needsText', { agent: sessionAgentLabel(agent) }));
      return { sent: false, landed: [] };
    }
    return held.length > 0 && upload ? sendWithFiles(text, held, upload) : deliver(text, []);
  }

  async function sendWithFiles(
    text: string,
    held: HeldFile[],
    put: (file: File) => Promise<void>,
  ): Promise<ChatSendResult> {
    const pasted = await pasteFiles(chat, held, put);
    if (pasted.stopped) {
      setFailure(pasted.error);
      return { sent: false, landed: pasted.landed };
    }
    return deliver(
      text,
      held.map(({ file }) => file),
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {failure ? (
        <ErrorAlert
          error={failure}
          fallback={t('errors.fallback')}
          title={t('sessions.session.file.failedTitle')}
          onDismiss={() => setFailure(null)}
        />
      ) : null}
      <ErrorAlert
        message={refusal ?? notOpened ?? notTaken ?? notStopped ?? tooEarly}
        onDismiss={() => {
          setRefusal(null);
          setDropped(null);
          setEarly(false);
        }}
      />
      {question?.questions ? (
        <ChatQuestionPicker
          key={question.id}
          card={questionCard}
          questions={question.questions}
          onAnswer={(answers, onDropped) =>
            giveAnswer(
              (dropped) => chat.answer(question.questions ?? [], answers, question.dialog, dropped),
              onDropped,
            )
          }
          onDismiss={
            state.interruptible
              ? (onDropped) => giveAnswer((dropped) => chat.interrupt(dropped), onDropped)
              : undefined
          }
        />
      ) : null}
      {permission && agent ? (
        <ChatPermissionCard
          key={asked}
          pending={permission}
          agentName={sessionAgentLabel(agent)}
          picked={answer.picked}
          opening={state.answering}
          onAnswer={(option, note) => {
            const went = giveAnswer(
              (dropped) => chat.answerPermission(permission.prompt, option, note, dropped),
              answer.dropped,
            );
            if (went) answer.took(permission, option);
            return went;
          }}
        />
      ) : null}
      {elsewhere ? <ChatTerminalWaitCard {...elsewhere} /> : null}
      <div hidden={blocked} className={blocked ? undefined : 'contents'}>
        <SessionChatComposer
          agent={agent}
          sessionId={sessionId}
          // Stop only where the chat's source can stop a turn (a cloud
          // session's cannot: its message waits with the source instead).
          busy={state.interruptible && (last?.working ?? false)}
          todos={latestTodos(state.turns)}
          model={modelName(latestModel(state.turns))}
          voice={voice}
          files={upload ? files : undefined}
          unsent={unsent}
          queued={state.queued}
          held={holdsQueue(state)}
          asking={state.asking !== null}
          context={latestContext(state.turns, state.status)}
          limits={{
            fiveHour: state.status?.fiveHour ?? null,
            sevenDay: state.status?.sevenDay ?? null,
          }}
          onSend={send}
          onStop={() => press((dropped) => chat.interrupt(dropped))}
          onSendQueued={(id) => chat.sendQueued(id)}
          onUnqueue={(id) => chat.unqueue(id)}
          onCompact={() => (coming ? setEarly(true) : chat.post('/compact'))}
          // Claude Code's commands are the ones the menu knows; a host that
          // predates the project's list still takes the built-ins.
          suggestion={offeredSuggestion(last, state.suggestion)}
          commands={hostCommands && agent === 'claude-code' ? (state.commands ?? []) : null}
          feedback={
            state.feedback ? (
              <ChatFeedbackDraftCard
                draft={state.feedback}
                onPress={(action) => chat.pressFeedback(action)}
                onOpenTerminal={onOpenTerminal}
              />
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
