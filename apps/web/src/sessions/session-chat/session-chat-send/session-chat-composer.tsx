import {
  AgentMark,
  ChatComposer,
  ComposerFile,
  ComposerStack,
  ComposerStackRow,
  ComposerTaskList,
  FieldError,
} from '@oppenheimer/design-system-web';
import { ListChecks } from '@oppenheimer/design-system-web/icons';
import {
  type ChatLimit,
  type ChatQueued,
  type ChatTodo,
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
  useCommandMenu,
  useComposerDraft,
  useDictation,
  useFieldCaret,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import { type ChatCommand, SESSION_FILE_ACCEPT } from '@oppenheimer/shared/protocol';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type HeldFile, useHeldFiles } from '../../hooks/use-held-files';
import { useTakeFiles } from '../../hooks/use-take-files';
import type { FileHandOff } from '../../lib/file-hand-off';
import { CHAT_MESSAGE_MAX_FILES, refusalText } from '../../lib/session-files';
import { insertCommand, sessionSlashQuery, sessionSlashRows } from './lib/slash-commands';
import { takesSuggestion } from './lib/suggestion-key';
import { SessionSlashMenu } from './session-slash-menu';

/** How a send went: all of it, or the files that reached the host before one did not. */
export type ChatSendResult = { sent: true } | { sent: false; landed: readonly string[] };

/**
 * The chat view's composer. What it sends is typed into the session's
 * terminal, so the agent reads it the way it reads the grid — slash commands
 * included. While the agent works, send becomes Stop, which presses Escape.
 * The agent's current task list is fused on top, the way Codex keeps it in
 * reach. One row under the conversation, its width, with the agent on the
 * left of the line under it and the model it last answered with on the right,
 * then how full its context is.
 * The mic before send dictates into the draft, added to its end, to be read
 * before it is sent: Enter while it records ends the recording, and the
 * next Enter sends.
 *
 * **The queue**: a message sent while the agent works waits on the stack,
 * under the tasks, until the turn ends (`SessionChat.post`). Each can be
 * sent now, taken back into the field to edit (ahead of whatever is being
 * written), or dropped. Enter on the empty field sends the first of them
 * now, so Enter twice sends a message into the turn under way. **The room left**: how full the agent's context is,
 * after the model, opening to the context in tokens (with Compact) and the
 * plan's usage limits (`ChatUsage`).
 *
 * **Files**, when the pane hands them in (`files`): the paperclip, a paste on
 * the chat and a drop on the pane all go through `useHeldFiles`, New
 * session's rule, and wait as chips over the field until the message goes.
 * A refused one is said under the field. A message may be files alone,
 * except to an agent that sends a file only with words (`filesNeedTextOf`,
 * which `SessionChatSend` refuses with the reason). While
 * they upload, send is held and says so; what did not reach the host stays,
 * with the words, to be sent again.
 *
 * **The `/` menu**, for an agent whose commands it knows (`commands`): while
 * a command is being typed before the caret, at the start of the draft or
 * after a space in it, the project's skills and commands that match open over
 * the box, and Claude Code's own commands too when it starts the draft. Up and
 * Down move, Tab (or Enter, at the start of the draft) writes `/<name> ` in
 * its place for its input to follow, Escape closes it for that draft.
 * Mid-sentence Enter still sends, since a `/word` there may be a path.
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
  files: handOff,
  queued,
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
  /** Messages written while the agent worked, waiting for its turn to end. */
  queued: readonly ChatQueued[];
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
  const [draft, setDraft] = useComposerDraft();
  const [sending, setSending] = useState(false);
  const { files, refusal, hold, release } = useHeldFiles(CHAT_MESSAGE_MAX_FILES);
  const picker = useRef<HTMLInputElement>(null);
  const dictation = useDictation({ voice, onText: dictateInto(setDraft) });
  useTakeFiles(handOff, hold);
  const field = useFieldCaret();
  const typed = commands ? sessionSlashQuery(draft, field.caret) : null;
  const slash = useCommandMenu({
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
  const done = todos?.filter((todo) => todo.status === 'completed').length ?? 0;
  // A list the agent has finished is history, which the turn already tells.
  const tasks =
    todos && todos.length > 0 && done < todos.length ? (
      <div className="flex flex-col">
        <ComposerStackRow icon={<ListChecks />} muted>
          {t('sessions.chat.tasks', { done, count: todos.length })}
        </ComposerStackRow>
        <ComposerTaskList
          tasks={todos.map((todo, index) => ({
            id: String(index),
            label: todo.text,
            state:
              todo.status === 'completed'
                ? 'done'
                : todo.status === 'in_progress'
                  ? 'running'
                  : 'todo',
          }))}
        />
      </div>
    ) : null;
  const above =
    feedback || tasks || queued.length > 0 ? (
      <ComposerStack>
        {feedback}
        {tasks}
        {queued.map((message) => (
          <ChatQueuedRow
            key={message.id}
            text={message.text}
            onSendNow={() => onSendQueued(message.id)}
            onEdit={() => {
              const text = onUnqueue(message.id);
              if (text !== null) setDraft((current) => (current ? `${text}\n${current}` : text));
            }}
            onRemove={() => onUnqueue(message.id)}
          />
        ))}
      </ComposerStack>
    ) : undefined;
  const first = queued[0];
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

  async function submit(text: string) {
    const carried = files;
    // Only files take long enough to say so; words alone go at once.
    if (carried.length > 0) setSending(true);
    const result = await onSend(text, carried);
    setSending(false);
    if (result.sent) {
      // What was written while the files uploaded was not sent: it stays.
      setDraft((current) => (current === text ? '' : current));
      // By id, so a file dropped while these uploaded stays for the next message.
      release(carried.map((file) => file.id));
    } else if (result.landed.length > 0) {
      release(result.landed);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {handOff ? (
        <input
          ref={picker}
          type="file"
          multiple
          accept={SESSION_FILE_ACCEPT}
          className="hidden"
          aria-label={t('sessions.chat.composer.attach')}
          onChange={(event) => {
            const picked = Array.from(event.currentTarget.files ?? []);
            // Cleared so choosing the same file again still fires a change.
            event.currentTarget.value = '';
            hold(picked);
          }}
        />
      ) : null}
      <ComposerEmojiBox draft={draft} setDraft={setDraft} track={field.track}>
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
          onSubmit={(text) => void submit(text)}
          onStop={onStop}
          // Not while files upload: the queued words would land among their paths.
          onEmptyEnter={first && !sending ? () => onSendQueued(first.id) : undefined}
          busy={busy && draft.trim() === '' && files.length === 0}
          sendBlockedReason={sending ? t('sessions.chat.composer.attaching') : undefined}
          allowEmpty={files.length > 0}
          placeholder={
            offered
              ? t('sessions.chat.composer.suggestion', { suggestion: offered })
              : agent
                ? t('sessions.chat.composer.placeholder', { agent: sessionAgentLabel(agent) })
                : t('sessions.chat.composer.placeholderAnyAgent')
          }
          above={above}
          dictation={dictationSlots(dictation)}
          onAttach={handOff ? () => picker.current?.click() : undefined}
          emoji={<ComposerEmojiButton draft={draft} setDraft={setDraft} />}
          attachments={
            files.length > 0
              ? files.map(({ id, file }) => (
                  <ComposerFile
                    key={id}
                    name={file.name}
                    removeLabel={t('sessions.chat.composer.removeAttachment', { name: file.name })}
                    onRemove={() => release([id])}
                  />
                ))
              : undefined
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
