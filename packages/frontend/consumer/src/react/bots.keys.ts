'use client';

import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import type { BotFollowUpsQuery } from '../modules/bots/bot.entity';
import type { RoutinesFilter } from '../modules/bots/bots.repository';

/**
 * Query key factory for the `bots` feature. A bot's documents and memory hang
 * under its detail, each with its own `list` leaf, so removing a bot drops its
 * whole subtree, and saving a document reads the pair and its own history
 * again, never the other document's.
 */
export const botsKeys = {
  all: ['bots'] as const,
  lists: () => [...botsKeys.all, 'list'] as const,
  list: () => [...botsKeys.lists()] as const,
  /** Every picker's first matches (the mention menu, the side-bot picker). */
  optionPages: () => [...botsKeys.lists(), 'options'] as const,
  options: (term: string) => [...botsKeys.optionPages(), term] as const,
  details: () => [...botsKeys.all, 'detail'] as const,
  detail: (id: string) => [...botsKeys.details(), id] as const,
  documents: (id: string) => [...botsKeys.detail(id), 'documents'] as const,
  documentList: (id: string) => [...botsKeys.documents(id), 'list'] as const,
  revisions: (id: string, name: BotDocumentName) =>
    [...botsKeys.documents(id), name, 'revisions'] as const,
  /** A save on its way from the editor beside the chat, for one opened before it has landed. */
  documentSave: (id: string, name: BotDocumentName) =>
    [...botsKeys.documents(id), name, 'save'] as const,
  memory: (id: string) => [...botsKeys.detail(id), 'memory'] as const,
  memoryList: (id: string) => [...botsKeys.memory(id), 'list'] as const,
  /** A save of the memory on its way, as `documentSave` is one of a file. */
  memorySave: (id: string) => [...botsKeys.memory(id), 'save'] as const,
  memoryDream: (id: string) => [...botsKeys.memory(id), 'dream'] as const,
  // What every bot of the reader's knows about them (Settings → Memory):
  // apart from any one bot's, so a write to a fact about them refreshes both.
  personMemory: () => [...botsKeys.all, 'person-memory'] as const,
  personAbout: () => [...botsKeys.personMemory(), 'about'] as const,
  personFacts: () => [...botsKeys.personMemory(), 'facts'] as const,
  skills: (id: string) => [...botsKeys.detail(id), 'skills'] as const,
  skillList: (id: string) => [...botsKeys.skills(id), 'list'] as const,
  /** A save on its way from a skill's file, as `documentSave` is one of a document. */
  skillSave: (id: string, skillId: string | null) =>
    [...botsKeys.skills(id), skillId ?? 'new', 'save'] as const,
  permissions: (id: string) => [...botsKeys.detail(id), 'permissions'] as const,
  // Settings → Computer: read off the home host each time, never announced.
  computer: (id: string) => [...botsKeys.detail(id), 'computer'] as const,
  computerFile: (id: string, kind: 'file' | 'job', ref: string) =>
    [...botsKeys.computer(id), kind, ref] as const,
  goal: (id: string) => [...botsKeys.detail(id), 'goal'] as const,
  usage: (id: string) => [...botsKeys.detail(id), 'usage'] as const,
  loop: (id: string) => [...botsKeys.detail(id), 'loop'] as const,
  followUps: (id: string) => [...botsKeys.detail(id), 'follow-ups'] as const,
  followUpsOf: (id: string, query: BotFollowUpsQuery) =>
    [
      ...botsKeys.followUps(id),
      { status: query.status ?? null, limit: query.limit ?? null },
    ] as const,
  suggestion: (id: string) => [...botsKeys.detail(id), 'suggestion'] as const,
  routines: (id: string) => [...botsKeys.detail(id), 'routines'] as const,
  /** The Routines tab's pages, oldest first, read one after the other. */
  routineList: (id: string) => [...botsKeys.routines(id), 'list'] as const,
  /** The chat panel's next ones: the soonest runs, then the paused. */
  routineNext: (id: string) => [...botsKeys.routines(id), 'next'] as const,
  // Every bot's, for `/automations`: apart from any one bot's, so a write to
  // one routine refreshes both by name.
  allRoutines: () => [...botsKeys.all, 'routine', 'list'] as const,
  allRoutinePage: (filter: RoutinesFilter) => [...botsKeys.allRoutines(), filter] as const,
  conversation: (id: string) => [...botsKeys.detail(id), 'conversation'] as const,
  // The pages older than the conversation's window the reader scrolled up into: only loading one writes it.
  olderMessages: (id: string) => [...botsKeys.detail(id), 'older-messages'] as const,
  // Sends the API has not answered, laid over the conversation: never read from the API.
  sendings: (id: string) => [...botsKeys.detail(id), 'sendings'] as const,
  image: (id: string, attachmentId: string) =>
    [...botsKeys.detail(id), 'image', attachmentId] as const,
  approvals: (id: string) => [...botsKeys.detail(id), 'approvals'] as const,
  pendingApproval: (id: string) => [...botsKeys.approvals(id), 'pending'] as const,
  // The card of questions the bot waits on (`ask_user`).
  pendingQuestion: (id: string) => [...botsKeys.detail(id), 'question'] as const,
  pendingForm: (id: string) => [...botsKeys.detail(id), 'form'] as const,
  // The workspace's approvals across its bots (the Inbox): apart from any one
  // bot's, and announced by `botApproval.changed`.
  workspaceApprovals: () => [...botsKeys.all, 'approvals'] as const,
  pendingApprovals: () => [...botsKeys.workspaceApprovals(), 'pending'] as const,
  // Each bot's latest notice (`notify`), across the workspace (the Inbox), and
  // announced by `botNotice.changed`.
  workspaceNotices: () => [...botsKeys.all, 'notices'] as const,
  // Which bots are working and which wait on you (the sidebar's shimmer and
  // amber dot), announced by `botTurn.changed` and `botApproval.changed`.
  activity: () => [...botsKeys.all, 'activity'] as const,
  groups: () => [...botsKeys.all, 'group'] as const,
  groupLists: () => [...botsKeys.groups(), 'list'] as const,
  groupList: () => [...botsKeys.groupLists()] as const,
  providers: () => [...botsKeys.all, 'provider'] as const,
  providerList: () => [...botsKeys.providers(), 'list'] as const,
  placesUsage: () => [...botsKeys.providers(), 'places-usage'] as const,
  // Under `providers()`: a key or sign-in changed changes what it can run on.
  utilityModel: () => [...botsKeys.providers(), 'utility'] as const,
  // Apart from `providers()`: a sign-in that lands refreshes the list, and must
  // not mint itself a new code doing so.
  chatgptLogins: () => [...botsKeys.all, 'chatgpt-login'] as const,
  chatgptLogin: () => [...botsKeys.chatgptLogins(), 'current'] as const,
  chatgptLoginStatus: (flowId: string | undefined) =>
    [...botsKeys.chatgptLogins(), 'status', flowId] as const,
};
