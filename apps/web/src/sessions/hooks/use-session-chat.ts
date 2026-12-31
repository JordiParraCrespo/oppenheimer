import type { ChatState, ChatTurn, SessionChat } from '@oppenheimer/frontend-consumer';
import { shareEntities, useFeatureFlag, useOnUnmount } from '@oppenheimer/frontend-core/react';
import { useState, useSyncExternalStore } from 'react';
import type { PaneReading } from '../lib/chat-view';
import { sessionChatFor } from '../lib/session-chats';
import { sessionDrafts } from '../lib/session-drafts';

/**
 * One terminal pane's chat view (0.7): the store the pane's stream feeds
 * (`useTerminal`'s `onChat`), the one this tab keeps for the session under
 * `key` (`session-chats.ts`), so a pane mounted again draws what it held.
 * The pane holds it without reading it, so a batch re-renders only what
 * subscribes below. Messages still waiting for the agent when the pane goes are
 * never typed out of sight: their words go back to `sessionId`'s composer,
 * ahead of what is being written there (a guest's go nowhere). What the
 * Compact button queued is no words of theirs.
 */
export function useSessionChat(key: string, sessionId?: string): SessionChat {
  const [chat] = useState(() => sessionChatFor(key));
  // Made now: by the time the pane goes, the tab may be another account's.
  const [giveBack] = useState(() => sessionId && sessionDrafts.returning(sessionId));
  // The kept chat outlives this pane, so the pane hands it back on
  // unmount (`SessionChat.detach`). React runs this cleanup just before its
  // terminal's, in the same commit; the stream feeds the chat only from its
  // socket's messages, so nothing reaches it between the two.
  useOnUnmount(() => {
    const words = chat.snapshot().queued.filter(({ text }) => text !== '/compact');
    if (giveBack && words.length > 0) giveBack(words.map(({ text }) => text).join('\n'));
    chat.detach();
  });
  return chat;
}

/**
 * One reading of the chat, drawn again when it changes. It is read once more as
 * the subscription starts: behind the terminal the chat view listens to nothing
 * (`ChatCover`), and React does not look again at a store that moved meanwhile.
 */
function useChatRead<T>(chat: SessionChat, read: () => T): T {
  const subscribe = (changed: () => void) => {
    const stop = chat.subscribe(changed);
    changed();
    return stop;
  };
  return useSyncExternalStore(subscribe, read, read);
}

/** Each chat's reading, kept so every batch is shared against the last one drawn. */
const sharedReads = new WeakMap<SessionChat, () => ChatState>();

/**
 * The chat's snapshot with what a batch left unchanged kept by identity. The
 * store rebuilds every turn from the whole transcript on each batch, so
 * without this every `ChatTurn`, and every block under it, would redraw on
 * each line the agent writes rather than only the turn that moved.
 */
function sharedRead(chat: SessionChat): () => ChatState {
  let read = sharedReads.get(chat);
  if (read) return read;
  let raw: ChatState | null = null;
  let shared: ChatState | null = null;
  read = () => {
    const next = chat.snapshot();
    if (next !== raw) {
      raw = next;
      // The list, not the state: an array is rebuilt from its shared items,
      // a record that changed is taken whole.
      const turns = shareEntities(shared?.turns, next.turns);
      shared =
        shared &&
        turns === shared.turns &&
        next.available === shared.available &&
        next.queued === shared.queued &&
        next.sending === shared.sending &&
        next.starting === shared.starting &&
        next.asking === shared.asking &&
        next.answering === shared.answering &&
        next.pasting === shared.pasting &&
        next.status === shared.status &&
        next.older === shared.older &&
        next.interruptible === shared.interruptible &&
        next.commands === shared.commands &&
        next.suggestion === shared.suggestion &&
        next.feedback === shared.feedback &&
        next.permission === shared.permission
          ? shared
          : { ...next, turns };
    }
    return shared ?? next;
  };
  sharedReads.set(chat, read);
  return read;
}

/** The chat as it stands, for the view that draws it; external store: `SessionChat`. */
export function useChatState(chat: SessionChat): ChatState {
  const read = sharedRead(chat);
  return useChatRead(chat, read);
}

/** The turns of one shared snapshot by id, built once per snapshot for every turn that looks itself up. */
const turnsById = new WeakMap<readonly ChatTurn[], Map<string, ChatTurn>>();

function turnOf(turns: readonly ChatTurn[], id: string): ChatTurn | undefined {
  let byId = turnsById.get(turns);
  if (!byId) {
    byId = new Map(turns.map((turn) => [turn.id, turn]));
    turnsById.set(turns, byId);
  }
  return byId.get(id);
}

/**
 * One turn of the chat, for the component that draws it: the same object
 * until that turn changes, so a line the agent writes redraws the turn it
 * landed in and no other. None once a reset has taken it away.
 */
export function useChatTurn(chat: SessionChat, id: string): ChatTurn | undefined {
  const read = sharedRead(chat);
  const select = () => turnOf(read().turns, id);
  return useChatRead(chat, select);
}

/**
 * A list read off each chat's turns, for a component that draws the list and
 * not the turns: the same array until what `project` takes from them changes, so
 * a line the agent writes into a turn already there does not redraw it.
 */
function turnList<T>(
  project: (turns: readonly ChatTurn[]) => readonly T[],
): (chat: SessionChat) => () => readonly T[] {
  const lists = new WeakMap<SessionChat, () => readonly T[]>();
  return (chat) => {
    let select = lists.get(chat);
    if (select) return select;
    const read = sharedRead(chat);
    let from: readonly ChatTurn[] | null = null;
    let list: readonly T[] = [];
    select = () => {
      const { turns } = read();
      if (turns !== from) {
        from = turns;
        list = shareEntities(list, project(turns));
      }
      return list;
    };
    lists.set(chat, select);
    return select;
  };
}

const turnIds = turnList((turns) => turns.map((turn) => turn.id));

/** The chat's turn ids, in order, for the list that lays the turns out. */
export function useChatTurnIds(chat: SessionChat): readonly string[] {
  const select = turnIds(chat);
  return useChatRead(chat, select);
}

/** One of the person's messages: the turn it opened, and what it says. */
interface ChatPromptLine {
  id: string;
  text: string;
}

const promptLines = turnList<ChatPromptLine>((turns) =>
  turns.flatMap(({ id, prompt }) => (prompt ? [{ id, text: prompt.text }] : [])),
);

/** What the person sent, in order. The work before the first message has none. */
export function useChatPrompts(chat: SessionChat): readonly ChatPromptLine[] {
  const select = promptLines(chat);
  return useChatRead(chat, select);
}

/** Whether the chat has held a turn since this tab began keeping it (`session-chats.ts`), also once it is emptied. */
export function useChatSpoken(chat: SessionChat): boolean {
  return useChatRead(chat, () => chat.snapshot().spoken);
}

/** Whether the host holds turns before the first one the chat holds, and whether a page of them is coming. */
export function useChatOlder(chat: SessionChat): ChatState['older'] {
  const older = () => chat.snapshot().older;
  return useChatRead(chat, older);
}

/** What the agent said of itself as the conversation started, for the chat's head. */
export function useChatStart(chat: SessionChat): ChatState['start'] {
  const start = () => chat.snapshot().start;
  return useChatRead(chat, start);
}

/** Where the conversation is: its first message on its way, the agent in a turn, or neither. */
export function useChatPhase(chat: SessionChat): 'sending' | 'working' | 'settled' {
  const phase = () => {
    const last = chat.snapshot().turns.at(-1);
    if (!last) return 'sending';
    return last.working ? 'working' : 'settled';
  };
  return useChatRead(chat, phase);
}

/** What went to the agent and is not in its transcript yet, drawn at the chat's end. */
export function useChatSending(chat: SessionChat): ChatState['sending'] {
  const sending = () => chat.snapshot().sending;
  return useChatRead(chat, sending);
}

/**
 * Whether anything is on its way, for a reader that needs only that: a
 * second send, or one of two landing, leaves it as it was and redraws nothing.
 */
export function useChatHasSending(chat: SessionChat): boolean {
  const any = () => chat.snapshot().sending.length > 0;
  return useSyncExternalStore(chat.subscribe, any, any);
}

/** Whether a first load's history is still arriving, for the chat to wait for it. */
export function useChatLoading(chat: SessionChat): boolean {
  const loading = () => chat.snapshot().loading;
  return useChatRead(chat, loading);
}

/** Whether the host sends this session's chat at all, for the toggle that offers it. */
export function useChatAvailable(chat: SessionChat): boolean {
  const available = () => chat.snapshot().available;
  return useChatRead(chat, available);
}

/**
 * What a terminal does with the pane's reading: whether it offers Terminal /
 * Chat (the host sends the transcript, or is about to, and `session_chat_view` is on) and
 * whether the chat is the view on screen. One decision for every terminal
 * that hosts a chat, a member's and a guest's.
 */
export function useChatReading(reading: PaneReading): { offered: boolean; shown: boolean } {
  const available = useChatAvailable(reading.chat);
  const flag = useFeatureFlag('session_chat_view');
  const offered = (available || reading.coming === true) && flag;
  return { offered, shown: offered && reading.view === 'chat' };
}

/** What the agent's spinner says this moment, for the line at the chat's foot; external store: `SessionChat`. */
export function useChatActivity(chat: SessionChat): ChatState['activity'] {
  const activity = () => chat.snapshot().activity;
  return useChatRead(chat, activity);
}
