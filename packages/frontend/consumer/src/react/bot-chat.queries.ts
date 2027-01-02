'use client';

import {
  type HookMutationOptions,
  useQueries,
  useQuery,
  useSubscription,
  useSuspenseQuery,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import type { BotAttachment } from '@oppenheimer/shared/schemas/bot';
import { type QueryClient, skipToken, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ConsumerApp } from '../di/consumer-app';
import type {
  BotApprovalEntity,
  BotConversationEntity,
  BotMessageEntity,
  BotRoomLeft,
  BotTurnEntity,
  BotWaitingMessage,
} from '../modules/bots/bot-conversation.entity';
import {
  BotLiveApprovals,
  type BotResolvedApprovals,
  botResolvedApprovals,
  NO_RESOLVED_APPROVALS,
  noteResolvedApproval,
  withoutClosedApproval,
} from '../modules/bots/live-approvals';
import {
  type BotLiveSubagents,
  type BotSubagentFrames,
  botLiveSubagents,
  forgetEndedBotSubagents,
  NO_BOT_SUBAGENTS,
  putBotSubagents,
} from '../modules/bots/live-subagents';
import {
  appendBotText,
  type BotLiveRetries,
  type BotLiveText,
  type BotTextBuffers,
  botLiveRetries,
  botLiveText,
  clearBotRetry,
  forgetEndedBotTurns,
  NO_BOT_RETRIES,
  NO_BOT_TEXT,
  noteBotRetry,
  putBotSnapshot,
} from '../modules/bots/live-text';
import {
  addOlderPage,
  type BotOlderMessages,
  fillOlderGap,
  olderCursor,
  slideOlder,
  windowReachingOlder,
  withOlderMessages,
} from '../modules/bots/older-messages';
import { type BotSending, withBotSendings } from '../modules/bots/sending';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';
import { mutation } from './mutation';

/**
 * A bot's chat: the stored conversation, sending, Stop, and the text a running
 * turn is writing.
 */

/** What a send drew in the chat, kept while the API answers it. */
interface SendBotMessageContext {
  sending: BotSending | null;
}

const NO_SENDINGS: readonly BotSending[] = [];

/**
 * Your sends to the bot the API has not answered yet, oldest first: their
 * own entry in the cache, never read from the API, which the send writes
 * and every reader of the chat lays over it ({@link withBotSendings}). The
 * stored conversation is never changed for them, so a read landing while
 * you wait cannot take one away, and a refusal only drops its entry.
 */
function useBotSendings(id: string): readonly BotSending[] {
  const { data } = useQuery<readonly BotSending[]>({
    queryKey: botsKeys.sendings(id),
    // Never read from the API: only the send writes it.
    queryFn: skipToken,
    initialData: NO_SENDINGS,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return data ?? NO_SENDINGS;
}

/**
 * The pages older than the window the reader scrolled up into
 * ({@link useLoadOlderBotMessages}): their own entry in the cache, never read
 * from the API on its own, so the window's reads, every time the bot writes,
 * neither drop nor read them again.
 */
function useBotOlderMessages(id: string): BotOlderMessages | null {
  const { data } = useQuery<BotOlderMessages | null>({
    queryKey: botsKeys.olderMessages(id),
    queryFn: skipToken,
    initialData: null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return data ?? null;
}

/**
 * The chat's read, the same for every reader of it: its newest window. When
 * the reader is up in older pages, those stay joined to it as it moves on:
 * what the window let go comes from the read before ({@link slideOlder}).
 * A window that moved past all of that (the bot wrote a window's worth since
 * the last read) reaches back to the older pages before it is drawn
 * ({@link windowReachingOlder}), so the chat never shows with a hole where
 * the reader may be; a read of the messages between that fails fails this
 * read, and the chat stays as it was until the next.
 */
function conversationQuery(app: ConsumerApp, queryClient: QueryClient, id: string) {
  const olderKey = botsKeys.olderMessages(id);
  return {
    queryKey: botsKeys.conversation(id),
    queryFn: async (): Promise<BotConversationEntity> => {
      const previous = queryClient.getQueryData<BotConversationEntity>(botsKeys.conversation(id));
      const window = await app.bots.findConversation(id);
      const older = queryClient.getQueryData<BotOlderMessages | null>(olderKey);
      if (!older || !window.hasOlder) return window;
      const slid = slideOlder(older, previous, window);
      if (slid !== 'gap') {
        if (slid !== older) queryClient.setQueryData(olderKey, slid);
        return window;
      }
      const reached = await windowReachingOlder(window, older, (before) =>
        app.bots.findConversation(id, before),
      );
      if (!reached) queryClient.setQueryData(olderKey, null);
      return reached ?? window;
    },
  };
}

/**
 * The newest messages, oldest first, and their turns, under a Suspense
 * `QueryState`; with the older pages the reader scrolled up into laid under
 * them.
 */
export function useSuspenseBotConversation(id: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  const older = useBotOlderMessages(id);
  return useSuspenseQuery<BotConversationEntity, Error>({
    ...conversationQuery(app, queryClient, id),
    select: (conversation) => withBotSendings(withOlderMessages(conversation, older), sendings),
  });
}

/**
 * Reads the page older than what the chat shows, for a reader who scrolled
 * to its top, and lays it under the rest. One page at a time: a call while
 * one is in flight, or once the chat shows its first message, does nothing.
 * `loadOlder` keeps one identity for the life of the chat.
 */
export function useLoadOlderBotMessages(id: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const load = useMutation<void, Error, void>({
    mutationKey: botsKeys.olderMessages(id),
    mutationFn: async () => {
      // This load counts itself: more than one is a page already on its way.
      if (queryClient.isMutating({ mutationKey: botsKeys.olderMessages(id) }) > 1) return;
      const window = queryClient.getQueryData<BotConversationEntity>(botsKeys.conversation(id));
      if (!window) return;
      const older = queryClient.getQueryData<BotOlderMessages | null>(botsKeys.olderMessages(id));
      const before = olderCursor(window, older);
      if (!before) return;
      const readBefore = (messageId: string) => app.bots.findConversation(id, messageId);
      const page = await readBefore(before);
      // Joined to the window it was asked from, then carried to the window as
      // it is now: a read that landed meanwhile let go of messages this page
      // does not hold, and pages that were drawn across a gap still being
      // read are joined here too, since that read's answer no longer applies.
      let added = addOlderPage(window, older, page);
      const now = queryClient.getQueryData<BotConversationEntity>(botsKeys.conversation(id));
      if (added && now?.hasOlder) {
        const slid = slideOlder(added, window, now);
        added = slid === 'gap' ? await fillOlderGap(now, added, readBefore) : slid;
      }
      queryClient.setQueryData(botsKeys.olderMessages(id), added);
    },
  });
  return { loadOlder: load.mutate, isPending: load.isPending, error: load.error };
}

/** What Settings says of a chat: how many messages it holds, the newest's time, whether a turn works. */
export interface BotHistory {
  messageCount: number;
  lastMessageAt: Date | null;
  /** A turn is queued or running: Clear history is refused until it ends. */
  busy: boolean;
}

/** The chat read as Settings → Profile's history row draws it, under a Suspense `QueryState`. */
export function useSuspenseBotHistory(id: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  return useSuspenseQuery<BotConversationEntity, Error, BotHistory>({
    ...conversationQuery(app, queryClient, id),
    select: (stored) => {
      const conversation = withBotSendings(stored, sendings);
      return {
        messageCount: conversation.messageCount,
        lastMessageAt: conversation.lastMessageAt,
        busy: conversation.activeTurn !== null,
      };
    },
  });
}

export interface ExportBotConversationVariables {
  id: string;
  /** What the file opens with. */
  header: string;
  /** One message as the file says it; an empty string leaves it out. */
  chunk: (message: BotMessageEntity) => string;
  /** The file's media type. */
  type: string;
}

/** The file's pieces: the header, then each message's as it arrives. */
async function piecesOf(
  messages: AsyncIterable<BotMessageEntity>,
  header: string,
  chunk: (message: BotMessageEntity) => string,
): Promise<string[]> {
  const parts = [header];
  for await (const message of messages) {
    const piece = chunk(message);
    if (piece) parts.push(piece);
  }
  return parts;
}

/**
 * Export: the whole chat read once when asked for, each message turned into
 * its piece of the file as it arrives, so the messages are never held
 * together; the pieces become the file. The finished file is still a whole
 * `Blob` in the browser, which is what a download needs.
 */
export const useExportBotConversation = mutation<Blob, ExportBotConversationVariables>({
  run: async (app, { id, header, chunk, type }) =>
    new Blob(await piecesOf(await app.bots.exportConversation(id), header, chunk), { type }),
});

/**
 * Clear history. The chat, its card, the sidebar's last line and the bot's
 * own read are read again, all empty of it now.
 */
export const useClearBotConversation = mutation<void, string>({
  run: (app, id) => app.bots.clearConversation(id),
  update: (queryClient, _data, id) => {
    queryClient.setQueryData(botsKeys.olderMessages(id), null);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: botsKeys.detail(id) }),
      queryClient.invalidateQueries({ queryKey: botsKeys.lists() }),
    ]);
  },
});

/**
 * The turn Stop applies to, for a reader that draws nothing while the chat
 * loads (the composer): `null` when nothing is queued or running.
 */
export function useBotActiveTurn(id: string): BotTurnEntity | null {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  const { data } = useQuery<BotConversationEntity, Error, BotTurnEntity | null>({
    ...conversationQuery(app, queryClient, id),
    select: (conversation) => withBotSendings(conversation, sendings).activeTurn,
  });
  return data ?? null;
}

/**
 * The conversation for a reader that draws nothing while it loads (the
 * activity panel beside the chat, which the chat's own read already fills):
 * `null` until it lands.
 */
export function useBotConversation(id: string): BotConversationEntity | null {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  const older = useBotOlderMessages(id);
  const { data } = useQuery<BotConversationEntity, Error, BotConversationEntity>({
    ...conversationQuery(app, queryClient, id),
    // With the older pages the reader scrolled up into, as the transcript has them.
    select: (conversation) => withBotSendings(withOlderMessages(conversation, older), sendings),
  });
  return data ?? null;
}

const NO_WAITING: readonly BotWaitingMessage[] = [];

/**
 * Your messages waiting behind the turn the bot works on, oldest first, for
 * the composer to hold above its field: nothing while the chat loads.
 */
export function useBotWaitingMessages(id: string): readonly BotWaitingMessage[] {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  const { data } = useQuery<BotConversationEntity, Error, readonly BotWaitingMessage[]>({
    ...conversationQuery(app, queryClient, id),
    select: (conversation) => withBotSendings(conversation, sendings).waitingMessages,
  });
  return data ?? NO_WAITING;
}

const NO_SENT: readonly string[] = [];

/** What you wrote to the bot, newest first, for the composer to recall: nothing while the chat loads. */
export function useBotSentTexts(id: string): readonly string[] {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  const { data } = useQuery<BotConversationEntity, Error, readonly string[]>({
    ...conversationQuery(app, queryClient, id),
    select: (conversation) => withBotSendings(conversation, sendings).sentTexts,
  });
  return data ?? NO_SENT;
}

const NO_ROOM: BotRoomLeft = { context: null, planLimits: null };

/** How much room the bot has left, as of its newest turn that said; none while the chat loads. */
export function useBotRoomLeft(id: string): BotRoomLeft {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const sendings = useBotSendings(id);
  const { data } = useQuery<BotConversationEntity, Error, BotRoomLeft>({
    ...conversationQuery(app, queryClient, id),
    select: (conversation) => withBotSendings(conversation, sendings).roomLeft,
  });
  return data ?? NO_ROOM;
}

/**
 * The chat read again, and its goal, loop and follow-ups (a line or a turn may
 * have set, moved or ended any of them); when a turn has ended, the bot too (its last activity moved),
 * its Needs input card (the turn may have raised one), its usage (an open
 * `/usage` card counts the turn) and the composer's suggestion (it answers the
 * bot's last words) and its routines, files, skills and memory (the turn may have changed any of them).
 */
function refetchChat(queryClient: QueryClient, id: string, ended: boolean): Promise<unknown> {
  const reads = [
    queryClient.invalidateQueries({ queryKey: botsKeys.conversation(id) }),
    queryClient.invalidateQueries({ queryKey: botsKeys.goal(id) }),
    queryClient.invalidateQueries({ queryKey: botsKeys.loop(id) }),
    queryClient.invalidateQueries({ queryKey: botsKeys.followUps(id) }),
  ];
  if (ended) {
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.lists() }));
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.approvals(id) }));
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.usage(id) }));
    // A turn may have run a routine, or saved, changed or deleted one: the
    // activity panel's scheduled tasks and the Routines tab follow it.
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.routines(id) }));
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.documents(id) }));
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.skillList(id) }));
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.memoryList(id) }));
    // A card answered on another device may have left a standing yes.
    reads.push(queryClient.invalidateQueries({ queryKey: botsKeys.permissions(id) }));
    // Reset, not just marked stale: the guess at an answer to the bot's earlier words is never shown beside its new ones.
    reads.push(queryClient.resetQueries({ queryKey: botsKeys.suggestion(id) }));
  }
  return Promise.all(reads);
}

export interface SendBotMessageVariables {
  id: string;
  content: string;
  /** Images uploaded for the message (`useUploadBotImage`), in the order attached. */
  attachments?: readonly BotAttachment[];
  /** Into the turn under way, at its next tool call, rather than after it. */
  steer?: boolean;
}

/**
 * Says something to the bot, optimistically: the send is drawn at once,
 * laid over the chat until the API answers ({@link useBotSendings}). On
 * success the chat is read again for the stored message and its turn, and
 * only then is the send's own entry dropped, so it is never off screen; on a
 * refusal its entry is dropped, and the chat is as it was read.
 */
export function useSendBotMessage(
  options?: HookMutationOptions<
    BotTurnEntity,
    Error,
    SendBotMessageVariables,
    SendBotMessageContext
  >,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const drop = (id: string, sending: BotSending | null | undefined) =>
    queryClient.setQueryData<readonly BotSending[]>(botsKeys.sendings(id), (sendings) =>
      sendings?.filter((pending) => pending !== sending),
    );
  return useMutation<BotTurnEntity, Error, SendBotMessageVariables, SendBotMessageContext>({
    ...withCacheOnSuccess(options, async (_turn, { id }, sent) => {
      await refetchChat(queryClient, id, true);
      drop(id, sent?.sending);
    }),
    mutationFn: ({ id, content, attachments, steer }) =>
      app.bots.sendMessage(
        id,
        content,
        attachments?.map((attachment) => attachment.id),
        steer,
      ),
    onMutate: async (variables, context) => {
      const stored = queryClient.getQueryData<BotConversationEntity>(
        botsKeys.conversation(variables.id),
      );
      const sending: BotSending = {
        key: crypto.randomUUID(),
        // Trimmed as the API stores it, so a read holding the stored message is told apart.
        content: variables.content.trim(),
        attachments: variables.attachments ?? [],
        steer: variables.steer ?? false,
        at: new Date(),
        seen: new Set(stored?.messages.map((message) => message.id)),
      };
      queryClient.setQueryData<readonly BotSending[]>(
        botsKeys.sendings(variables.id),
        (sendings = NO_SENDINGS) => [...sendings, sending],
      );
      // The suggestion answered the bot's last words, which this send answers instead; a read
      // still in flight is called off first, or its answer would put the old guess back.
      await queryClient.cancelQueries({ queryKey: botsKeys.suggestion(variables.id) });
      queryClient.setQueryData(botsKeys.suggestion(variables.id), null);
      await options?.onMutate?.(variables, context);
      return { sending };
    },
    onError: (error, variables, sent, context) => {
      drop(variables.id, sent?.sending);
      return options?.onError?.(error, variables, sent, context);
    },
  });
}

export interface UploadBotImageVariables {
  id: string;
  file: Blob;
}

/**
 * Stores an image picked in the composer, before the message is sent, so a
 * refusal (not an image, too large, a model that reads none) is said while
 * the person is still writing. Nothing is read again: nothing on screen
 * holds it until the message is sent.
 */
export const useUploadBotImage = mutation<BotAttachment, UploadBotImageVariables>({
  run: (app, { id, file }) => app.bots.uploadImage(id, file),
});

/** A message's images, as `useBotImages` reads them: each one's bytes once they are in. */
export interface BotImageReads {
  blobs: readonly (Blob | undefined)[];
  /** Which could not be read, by position. */
  failed: readonly boolean[];
}

/** Module-level, so TanStack keeps the combined value while no read changes. */
function combineImages(results: { data: Blob | undefined; isError: boolean }[]): BotImageReads {
  return {
    blobs: results.map((result) => result.data),
    failed: results.map((result) => result.isError),
  };
}

/**
 * The images one message of a bot's chat carried, each its bytes as a
 * `Blob`, in order, for the chat to draw and open. They never change under
 * an id, so they are read once; like everything under `bots`, they are never
 * written to the persisted cache.
 */
export function useBotImages(id: string, attachmentIds: readonly string[]) {
  const app = useConsumerApp();
  return useQueries({
    queries: attachmentIds.map((attachmentId) => ({
      queryKey: botsKeys.image(id, attachmentId),
      queryFn: () => app.bots.readImage(id, attachmentId),
      staleTime: Number.POSITIVE_INFINITY,
      structuralSharing: false,
    })),
    combine: combineImages,
  });
}

export interface CancelBotTurnVariables {
  id: string;
  turnId: string;
}

/** Stop: a queued turn ends now, a running one at its next step. */
export const useCancelBotTurn = mutation<BotTurnEntity, CancelBotTurnVariables>({
  run: (app, { id, turnId }) => app.bots.cancelTurn(id, turnId),
  update: (queryClient, turn, { id }) => refetchChat(queryClient, id, !turn.isActive),
});

export type { BotLiveRetries, BotLiveSubagents, BotLiveText };

/** A bot's chat as it happens, beyond what is stored: by turn, and by `delegate` call. */
export interface BotLive {
  /** The text each running turn is writing, by turn id. */
  text: BotLiveText;
  /** The turns waiting to try a refused call again, and why. */
  retrying: BotLiveRetries;
  /** Where each child of a running `delegate` call is, by the call's id. */
  subagents: BotLiveSubagents;
  /** Cards decided while the chat is open, by any tab or device, whose line is not stored yet. */
  resolved: BotResolvedApprovals;
}

/**
 * The chat, live, while the screen is up: the text each running turn is
 * writing that the stored conversation does not hold yet, which turns wait
 * on a provider that refused a call (until they write again), and where the
 * children of a running `delegate` call are. The stream's text is kept by
 * block ({@link BotTextBuffers}): deltas the turn's text already holds are
 * dropped by `seq`, and the `snapshot` the stream sends as it comes up
 * replaces the block being written, so what was published while it was down
 * is not lost. What is drawn is derived from it and the conversation in
 * render ({@link botLiveText}), so a read landing early or late never draws
 * stored text twice or drops it. A call's children are its
 * newest frame until its stored step ends it ({@link botLiveSubagents}).
 *
 * The conversation is read again the moment a message is stored or a turn
 * moves, and each time the stream comes up (the first connect included) for
 * what the gap may have missed.
 *
 * Needs input cards: one some tab or device decided (`approval_resolved`)
 * leaves the card at once, before the approvals are read again, and its
 * decided line is drawn until the stored one lands ({@link botResolvedApprovals}).
 * One raised while the text is half a line waits for the line to end, or
 * 600 ms ({@link BotApprovalHold}).
 */
export function useBotLive(id: string): BotLive {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const { data: conversation } = useSuspenseBotConversation(id);
  const [streamed, setStreamed] = useState<{
    id: string;
    buffers: BotTextBuffers;
    frames: BotSubagentFrames;
  }>({ id, buffers: NO_BOT_TEXT, frames: NO_BOT_SUBAGENTS });
  const [waits, setWaits] = useState<{ id: string; retries: BotLiveRetries }>({
    id,
    retries: NO_BOT_RETRIES,
  });
  const [decided, setDecided] = useState<{ id: string; resolved: BotResolvedApprovals }>({
    id,
    resolved: NO_RESOLVED_APPROVALS,
  });

  // Subscribes to the bot's stream, an outside system, while the chat is open.
  useSubscription(id, () => {
    const stream = app.bots.openStream(id);
    const key = botsKeys.conversation(id);
    const change = (
      next: (state: { buffers: BotTextBuffers; frames: BotSubagentFrames }) => {
        buffers: BotTextBuffers;
        frames: BotSubagentFrames;
      },
    ) =>
      setStreamed((current) => {
        const mine =
          current.id === id ? current : { buffers: NO_BOT_TEXT, frames: NO_BOT_SUBAGENTS };
        const { buffers, frames } = next(mine);
        // Memory only: an ended turn is not drawn whether or not it is dropped here.
        const read = queryClient.getQueryData<BotConversationEntity>(key);
        const kept = {
          buffers: forgetEndedBotTurns(buffers, read),
          frames: forgetEndedBotSubagents(frames, read),
        };
        return current.id === id &&
          kept.buffers === current.buffers &&
          kept.frames === current.frames
          ? current
          : { id, ...kept };
      });
    const retry = (next: (retries: BotLiveRetries) => BotLiveRetries) =>
      setWaits((current) => {
        const retries = next(current.id === id ? current.retries : NO_BOT_RETRIES);
        return current.id === id && retries === current.retries ? current : { id, retries };
      });
    const update = (next: (buffers: BotTextBuffers) => BotTextBuffers) =>
      change((state) => ({ ...state, buffers: next(state.buffers) }));
    // A decided card is retired for good the first time a read holds its line.
    const retireStored = (read: BotConversationEntity | undefined) =>
      setDecided((current) => {
        if (current.id !== id || !read) return current;
        const resolved = botResolvedApprovals(current.resolved, read);
        return resolved === current.resolved ? current : { id, resolved };
      });
    const conversationKey = JSON.stringify(key);
    const offStored = queryClient.getQueryCache().subscribe((cached) => {
      if (cached.type !== 'updated' || JSON.stringify(cached.query.queryKey) !== conversationKey) {
        return;
      }
      retireStored(cached.query.state.data as BotConversationEntity | undefined);
    });
    const approvals = new BotLiveApprovals({
      readCards: () => void queryClient.invalidateQueries({ queryKey: botsKeys.approvals(id) }),
      closeCard: (approvalId) =>
        queryClient.setQueryData<BotApprovalEntity | null>(botsKeys.pendingApproval(id), (card) =>
          withoutClosedApproval(card, approvalId),
        ),
      keepLine: (frame) =>
        setDecided((current) => {
          const noted = noteResolvedApproval(
            current.id === id ? current.resolved : NO_RESOLVED_APPROVALS,
            frame,
          );
          const read = queryClient.getQueryData<BotConversationEntity>(key);
          const resolved = read ? botResolvedApprovals(noted, read) : noted;
          return current.id === id && resolved === current.resolved ? current : { id, resolved };
        }),
    });
    let up = false;

    const offStatus = stream.onStatus((status) => {
      const now = status === 'live';
      if (now && !up) {
        void refetchChat(queryClient, id, false);
        void queryClient.invalidateQueries({ queryKey: botsKeys.approvals(id) });
      }
      up = now;
    });
    const offEvent = stream.onEvent((event) => {
      if (approvals.see(event)) return;
      switch (event.type) {
        case 'retrying':
          retry((retries) => noteBotRetry(retries, event.turnId, event.reason));
          return;
        case 'text':
          retry((retries) => clearBotRetry(retries, event.turnId));
          update((buffers) => appendBotText(buffers, event));
          return;
        case 'snapshot':
          update((buffers) => putBotSnapshot(buffers, event));
          return;
        case 'subagents':
          change((state) => ({ ...state, frames: putBotSubagents(state.frames, event) }));
          return;
        case 'question':
          void queryClient.invalidateQueries({ queryKey: botsKeys.pendingQuestion(id) });
          return;
        case 'form':
          void queryClient.invalidateQueries({ queryKey: botsKeys.pendingForm(id) });
          return;
        case 'message':
        case 'turn': {
          retry((retries) => clearBotRetry(retries, event.turnId));
          const ended =
            event.type === 'turn' && event.status !== 'queued' && event.status !== 'running';
          void refetchChat(queryClient, id, ended);
          return;
        }
      }
    });
    stream.open();
    return () => {
      offStatus();
      offEvent();
      offStored();
      approvals.dispose();
      stream.dispose();
    };
  });

  const mine = streamed.id === id;
  return {
    text: botLiveText(mine ? streamed.buffers : NO_BOT_TEXT, conversation),
    retrying: botLiveRetries(waits.id === id ? waits.retries : NO_BOT_RETRIES, conversation),
    subagents: botLiveSubagents(mine ? streamed.frames : NO_BOT_SUBAGENTS, conversation),
    resolved: botResolvedApprovals(
      decided.id === id ? decided.resolved : NO_RESOLVED_APPROVALS,
      conversation,
    ),
  };
}
