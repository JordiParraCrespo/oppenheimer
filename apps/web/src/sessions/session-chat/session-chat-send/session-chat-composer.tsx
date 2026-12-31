import { AgentMark, ChatComposer, ComposerStack, FieldError } from '@oppenheimer/design-system-web';
import {
  type ChatLimit,
  type ChatQueued,
  type ChatTodo,
  openTasks,
  type SessionAgent,
  sessionAgentLabel,
} from '@oppenheimer/frontend-consumer';
import {
  ChatQueuedRow,
  ChatUsage,
  type ChatUsageContext,
  ComposerEmojiBox,
  ComposerEmojiButton,
  dictateInto,
  dictationSlots,
  useDictation,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import type { ChatCommand } from '@oppenheimer/shared/protocol';
import { type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { HeldFile } from '../../hooks/use-held-files';
import type { FileHandOff } from '../../lib/file-hand-off';
import { refusalText } from '../../lib/session-files';
import type { UnsentFiles } from '../../lib/unsent-files';
import { ChatFilePicker } from './chat-file-picker';
import { ChatHeldFiles } from './chat-held-files';
import { ChatTasks } from './chat-tasks';
import { type ChatSendResult, useChatMessage } from './hooks/use-chat-message';
import { useSessionSlash } from './hooks/use-session-slash';
import { composerPlaceholder } from './lib/composer-placeholder';
import { takesSuggestion } from './lib/suggestion-key';
import { SessionSlashMenu } from './session-slash-menu';

/**
 * The chat view's composer. What it sends is typed into the session's
 * terminal, so the agent reads it the way it reads the grid — slash commands
 * included. While the agent works, send becomes Stop, which presses the agent's own key (`stopOf`).
 * The agent's current task list is fused on top (`ChatTasks`). One row under
 * the conversation, its width, with the agent on the left of the line under it
 * and the model it last answered with on the right, then how full its context
 * is.
 * The mic before send dictates into the draft, added to its end, to be read
 * before it is sent: Enter while it records ends the recording, and the
 * next Enter sends.
 *
 * **The queue**: a message sent while the agent works, starts, asks or takes
 * files waits on the stack, under the tasks, until it can go (`SessionChat.post`). Each can be
 * sent now (not while the agent starts or asks, nor while files upload), taken back into the field to edit (ahead of whatever is being
 * written), or dropped. Enter on the empty field sends the first of them
 * now, so Enter twice sends a message into the turn under way. **The room left**: how full the agent's context is,
 * after the model, opening to the context in tokens (with Compact) and the
 * plan's usage limits (`ChatUsage`).
 *
 * **Files**, when the pane hands them in (`files`), wait over the
 * field (`ChatHeldFiles`) and go with the message (`useChatMessage`). A refused one is said
 * under the field. A message may be files alone, except to an agent that sends
 * a file only with words (`filesNeedTextOf`, which `SessionChatSend` refuses
 * with the reason).
 *
 * **The `/` menu** offers the agent's commands as one is typed
 * (`useSessionSlash`).
 *
 * **The suggestion**: the next message the agent predicts, off its own input
 * box (`suggestion`), stands in the empty field as its placeholder, and Tab
 * takes it into the draft to send or edit, the way Tab takes it in the
 * agent's terminal.
 */
export function SessionChatComposer({
  agent,
  busy,
  todos,
  model,
  voice,
  sessionId,
  files: handOff,
  unsent,
  queued,
  held,
  asking,
  context,
  limits,
  onSend,
  onStop,
  onSendQueued,
  onUnqueue,
  onCompact,
  commands,
  suggestion,
  feedback,
}: {
  /** Whose conversation it is, named on the line under the field; none for a guest. */
  agent: SessionAgent | null;
  /** Who hears a recording: the workspace's dictation, when it has one. */
  voice: VoiceInput;
  busy: boolean;
  todos: ChatTodo[] | null;
  /** The model the agent last answered with, as people say it. */
  model: string | null;
  /** Where the pane hands the files it catches; present, a message can carry files. */
  files?: FileHandOff;
  /** The reader's own session, which a half-written message is kept for; none for a guest. */
  sessionId?: string;
  /** Where the files of a message not sent wait while this composer is off the page. */
  unsent?: UnsentFiles;
  /** Messages waiting until the agent is free (`SessionChat.post`). */
  queued: readonly ChatQueued[];
  /** The agent is not up yet or asks something, or files are going to it, so nothing queued can go now. */
  held: boolean;
  /** It is a question that holds them, which the queue says. */
  asking: boolean;
  /** How full the agent's context is, once the host sends its counts. */
  context: ChatUsageContext | null;
  /** The plan's usage windows, from the agent's status line on the host. */
  limits: { fiveHour: ChatLimit | null; sevenDay: ChatLimit | null };
  onSend: (text: string, files: HeldFile[]) => Promise<ChatSendResult>;
  onStop: () => void;
  onSendQueued: (id: string) => void;
  /** Takes a queued message back; its text, when it was still there. */
  onUnqueue: (id: string) => string | null;
  onCompact: () => void;
  /** The project's slash commands for the `/` menu; null offers no menu. */
  commands: readonly ChatCommand[] | null;
  /** The next message the agent suggests; null when it suggests none. */
  suggestion: string | null;
  /** The feedback the agent drafted, on top of the stack (`ChatFeedbackDraftCard`). */
  feedback?: ReactNode;
}) {
  const { t } = useTranslation();
  const message = useChatMessage({ sessionId, handOff, unsent, onSend });
  const { draft, setDraft, files, refusal, sending } = message;
  const picker = useRef<HTMLInputElement>(null);
  const dictation = useDictation({ voice, onText: dictateInto(setDraft) });
  const { menu: slash, track } = useSessionSlash({ draft, setDraft, commands });
  const tasks = openTasks(todos);
  const above =
    feedback || tasks || queued.length > 0 ? (
      <ComposerStack>
        {feedback}
        {tasks ? <ChatTasks {...tasks} /> : null}
        {queued.map((waiting) => (
          <ChatQueuedRow
            key={waiting.id}
            text={waiting.text}
            afterAnswer={asking}
            onSendNow={held ? undefined : () => onSendQueued(waiting.id)}
            onEdit={() => {
              const text = onUnqueue(waiting.id);
              if (text !== null) setDraft((current) => (current ? `${text}\n${current}` : text));
            }}
            onRemove={() => onUnqueue(waiting.id)}
          />
        ))}
      </ComposerStack>
    ) : undefined;
  // What an Enter on the empty field sends now.
  const first = held ? undefined : queued[0];
  // Offered only over an empty field, while the agent waits for a message.
  const offered = suggestion && draft === '' && !busy ? suggestion : null;
  const meter =
    context || limits.fiveHour || limits.sevenDay ? (
      <ChatUsage
        context={context}
        fiveHour={limits.fiveHour}
        sevenDay={limits.sevenDay}
        onCompact={onCompact}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-2">
      {handOff ? <ChatFilePicker ref={picker} onFiles={message.hold} /> : null}
      <ComposerEmojiBox draft={draft} setDraft={setDraft} track={track}>
        {slash.groups ? (
          <SessionSlashMenu
            project={slash.groups.project}
            builtIns={slash.groups.builtIns}
            highlighted={slash.highlighted}
            onPick={slash.pick}
          />
        ) : null}
        <ChatComposer
          onKeyDownCapture={(event) => {
            slash.onKeyDownCapture(event);
            if (!offered || !takesSuggestion(event)) return;
            event.preventDefault();
            setDraft(offered);
          }}
          value={draft}
          onValueChange={setDraft}
          onSubmit={(text) => void message.submit(text)}
          onStop={onStop}
          onEmptyEnter={first ? () => onSendQueued(first.id) : undefined}
          busy={busy && draft.trim() === '' && files.length === 0}
          sendBlockedReason={sending ? t('sessions.chat.composer.attaching') : undefined}
          allowEmpty={files.length > 0}
          placeholder={composerPlaceholder(t, { suggestion: offered, agent })}
          above={above}
          dictation={dictationSlots(dictation)}
          onAttach={handOff ? () => picker.current?.click() : undefined}
          emoji={<ComposerEmojiButton draft={draft} setDraft={setDraft} />}
          attachments={
            files.length > 0 ? (
              <ChatHeldFiles
                files={files}
                sending={sending}
                onRemove={(id) => message.release([id])}
              />
            ) : undefined
          }
          tools={
            agent ? (
              <span className="flex items-center gap-1.5">
                <AgentMark agent={agent} className="size-3.5" />
                {sessionAgentLabel(agent)}
              </span>
            ) : undefined
          }
          engine={
            meter || model ? (
              <>
                {model}
                {meter}
              </>
            ) : undefined
          }
          labels={{
            send: t('sessions.chat.composer.send'),
            stop: t('sessions.chat.composer.stop'),
            attach: t('sessions.chat.composer.attach'),
          }}
        />
      </ComposerEmojiBox>
      {refusal ? (
        <FieldError className="mx-4.5">
          {refusalText(refusal, t, 'sessions.chat.composer')}
        </FieldError>
      ) : null}
    </div>
  );
}
