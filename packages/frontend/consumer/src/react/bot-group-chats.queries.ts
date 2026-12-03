'use client';

import { useSuspenseQueries, useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type {
  BotGroupChatEntity,
  BotGroupChatTranscript,
} from '../modules/bots/bot-group-chat.entity';
import type { UpdateBotGroupChatInput } from '../modules/bots/bot-group-chats.repository';
import {
  withNewestGroupChatLines,
  withOlderGroupChatLines,
} from '../modules/bots/group-chat-lines';
import { botsKeys } from './bots.keys';
import { useBotListQuery } from './bots.queries';
import { useConsumerApp } from './context';
import { mutation } from './mutation';

/**
 * The reader's group chats under a Suspense `QueryState`, the one with the
 * newest line first, with the bots their members are drawn from, read side
 * by side. `error` is a refetch that failed over data drawn.
 */
export function useSuspenseBotGroupChats() {
  const app = useConsumerApp();
  const [rooms, bots] = useSuspenseQueries({
    queries: [
      {
        queryKey: botsKeys.groupChatList(),
        queryFn: () => app.botGroupChats.findAll(),
      },
      useBotListQuery(),
    ],
  });
  return { rooms: rooms.data, bots: bots.data, error: rooms.error ?? bots.error };
}

/**
 * One room under a Suspense `QueryState`, its name and members, with the
 * bots its members are drawn from (their names and faces), read side by
 * side. `error` is a refetch that failed over data drawn.
 */
export function useSuspenseBotGroupChat(id: string) {
  const app = useConsumerApp();
  const [room, bots] = useSuspenseQueries({
    queries: [
      {
        queryKey: botsKeys.groupChat(id),
        queryFn: () => app.botGroupChats.findById(id),
      },
      useBotListQuery(),
    ],
  });
  return { room: room.data, bots: bots.data, error: room.error ?? bots.error };
}

/**
 * Writes the room's newest page over what the reader holds
 * ({@link withNewestGroupChatLines}), read at the moment it lands, so an older
 * page laid above it while the read was out is kept.
 */
function putNewestLines(queryClient: QueryClient, id: string, page: BotGroupChatTranscript) {
  return queryClient.setQueryData<BotGroupChatTranscript>(botsKeys.groupChatLines(id), (held) =>
    withNewestGroupChatLines(held, page),
  );
}

/**
 * A room's lines under a Suspense `QueryState`, oldest first: the newest page,
 * with the older pages the reader scrolled up into kept under it, and which
 * members are answering now. Read again on the members' streams
 * ({@link useBotGroupChatLive}).
 */
export function useSuspenseBotGroupChatLines(id: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useSuspenseQuery<BotGroupChatTranscript, Error>({
    queryKey: botsKeys.groupChatLines(id),
    queryFn: async () => {
      const page = await app.botGroupChats.findLines(id);
      return withNewestGroupChatLines(
        queryClient.getQueryData<BotGroupChatTranscript>(botsKeys.groupChatLines(id)),
        page,
      );
    },
  });
}

/**
 * The page older than the oldest line the reader holds, laid above it. Its
 * failure is the hook's `error`, for the transcript to say; the reader
 * scrolling back up asks again.
 */
export function useLoadOlderBotGroupChatLines(id: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const load = useMutation({
    mutationFn: async () => {
      const held = queryClient.getQueryData<BotGroupChatTranscript>(botsKeys.groupChatLines(id));
      const oldest = held?.hasOlder ? held.lines[0] : undefined;
      if (!oldest) return;
      const page = await app.botGroupChats.findLines(id, oldest.id);
      queryClient.setQueryData<BotGroupChatTranscript>(
        botsKeys.groupChatLines(id),
        (current) => current && withOlderGroupChatLines(current, page),
      );
    },
  });
  return { loadOlder: load.mutate, isPending: load.isPending, error: load.error };
}

/** `live` while every member's stream is up; `down` while any is redialling or refused. */
export type BotGroupChatLiveStatus = 'live' | 'down';

/**
 * The room, live, while it is on screen. There is no stream of the room's
 * own: each member's bot stream says when a line is posted in a room it is
 * in (`group_chat_line`) and when its turns move (`turn`), so the room holds
 * one stream per member, opened when the room opens or its members change
 * and closed when it leaves, and reads its lines again on either, and each
 * time a stream comes back up for what the gap missed. A line posted moves
 * the room up the list, so the list is read again with it.
 */
export function useBotGroupChatLive(id: string, botIds: readonly string[]): BotGroupChatLiveStatus {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const members = botIds.join(',');
  const [down, setDown] = useState<{ key: string; ids: readonly string[] }>({ key: '', ids: [] });
  const key = `${id}:${members}`;

  // Subscribes to each member's bot stream, an outside system, while the room is open.
  useEffect(() => {
    const ids = members ? members.split(',') : [];
    const lines = () =>
      void queryClient.invalidateQueries({ queryKey: botsKeys.groupChatLines(id) });
    const mark = (botId: string, isDown: boolean) =>
      setDown((current) => {
        const was = current.key === key ? current.ids : [];
        if (was.includes(botId) === isDown && current.key === key) return current;
        return {
          key,
          ids: isDown
            ? [...was.filter((other) => other !== botId), botId]
            : was.filter((other) => other !== botId),
        };
      });
    const offs = ids.map((botId) => {
      const stream = app.bots.openStream(botId);
      let up = false;
      const offStatus = stream.onStatus((status) => {
        const now = status === 'live';
        if (now && !up) lines();
        // Not up yet is not down: only a stream that dropped, or was refused, is.
        if (now) mark(botId, false);
        else if (up || status === 'closed') mark(botId, true);
        up = now;
      });
      const offEvent = stream.onEvent((event) => {
        if (event.type === 'group_chat_line' && event.groupChatId === id) {
          lines();
          void queryClient.invalidateQueries({ queryKey: botsKeys.groupChatList() });
        } else if (event.type === 'turn') {
          lines();
        }
      });
      stream.open();
      return () => {
        offStatus();
        offEvent();
        stream.dispose();
      };
    });
    return () => {
      for (const off of offs) off();
    };
  }, [app, queryClient, id, members, key]);

  return down.key === key && down.ids.length > 0 ? 'down' : 'live';
}

export interface CreateBotGroupChatVariables {
  name: string;
  /** The members, in the order the room answers in. */
  botIds: readonly string[];
}

/** New group chat: the room joins the list at the top, its newest-line time its making. */
export const useCreateBotGroupChat = mutation<BotGroupChatEntity, CreateBotGroupChatVariables>({
  run: (app, { name, botIds }) => app.botGroupChats.create(name, botIds),
  update: (queryClient, created) => {
    queryClient.setQueryData(botsKeys.groupChat(created.id), created);
    return queryClient.invalidateQueries({ queryKey: botsKeys.groupChatList() });
  },
});

export interface UpdateBotGroupChatVariables {
  id: string;
  input: UpdateBotGroupChatInput;
}

/**
 * Rename a room or change who is in it. A member taken out takes its part of
 * the room with it, so the lines are read again too.
 */
export const useUpdateBotGroupChat = mutation<BotGroupChatEntity, UpdateBotGroupChatVariables>({
  run: (app, { id, input }) => app.botGroupChats.update(id, input),
  update: (queryClient, saved) => {
    queryClient.setQueryData(botsKeys.groupChat(saved.id), saved);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: botsKeys.groupChatList() }),
      queryClient.invalidateQueries({ queryKey: botsKeys.groupChatLines(saved.id) }),
    ]);
  },
});

/** Delete a room: it leaves the list. */
export const useDeleteBotGroupChat = mutation<void, string>({
  run: (app, id) => app.botGroupChats.remove(id),
  update: (queryClient, _data, id) => {
    queryClient.setQueryData<BotGroupChatEntity[]>(botsKeys.groupChatList(), (rows) =>
      rows?.filter((row) => row.id !== id),
    );
  },
});

export interface PostBotGroupChatLineVariables {
  id: string;
  content: string;
  /** The members the line names, by id: each of them answers. */
  mentions: readonly string[];
}

/**
 * Say something in a room. The API answers with the room's newest lines,
 * the one just said among them and the members it woke answering, written
 * over what the reader holds; the room moves to the top of the list.
 */
export const usePostBotGroupChatLine = mutation<
  BotGroupChatTranscript,
  PostBotGroupChatLineVariables
>({
  run: (app, { id, content, mentions }) => app.botGroupChats.postLine(id, content, mentions),
  update: (queryClient, page, { id }) => {
    putNewestLines(queryClient, id, page);
    return queryClient.invalidateQueries({ queryKey: botsKeys.groupChatList() });
  },
});
