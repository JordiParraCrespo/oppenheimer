import {
  type AutomationResponseDto,
  type AutomationRunResponseDto,
  type AutomationTriggerResponseDto,
  type CreateAutomationRequest,
  heyApiSdk,
  type UpdateAutomationRequest,
} from '@oppenheimer/api-client';
import { callApi, walkPages } from '@oppenheimer/frontend-core/kernel';
import { isCodingAgentId } from '@oppenheimer/shared/agents';
import type { TriggerFilter } from '@oppenheimer/shared/automations';
import { nextNumberedPage } from '@oppenheimer/shared/paging';
import { AUTOMATIONS_MAX_LIMIT } from '@oppenheimer/shared/schemas/automation';
import { CLOUD_AGENT_IDS } from '@oppenheimer/shared/schemas/cloud-agent';
import { injectable } from 'inversify';
import {
  type AutomationAgentId,
  AutomationEntity,
  type AutomationInput,
  type AutomationListFilter,
  type AutomationPage,
  AutomationRunEntity,
  type AutomationTrigger,
  type AutomationWalk,
  type RunHistory,
  type RunHistoryFilter,
  type RunPage,
  type RunsFilter,
  type RunWalk,
  type TriggerInput,
  type TriggerPreview,
  type UpdateAutomationInput,
} from './automation.entity';
import { AutomationsErrors } from './automations.errors';

/** How far `findEveryScheduled` walks: a thousand scheduled automations. */
const SCHEDULE_WALK_PAGES_MAX = 10;

/** The largest page `GET /automation-runs` answers. */
const RUN_WALK_PAGE_SIZE = 100;
/** How far `findEveryRun` walks: a thousand runs, far past a day of failures. */
const RUN_WALK_PAGES_MAX = 10;

function date(value: string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}

function filterOf(dto: AutomationTriggerResponseDto['filter']): TriggerFilter {
  return dto?.op === 'equals' && dto.value ? { op: 'equals', value: dto.value } : { op: 'any' };
}

/** A saved trigger as the console reads it; a kind this client does not know reads as none. */
export function triggerOf(dto: AutomationTriggerResponseDto): AutomationTrigger | null {
  if (dto.source === 'schedule' && dto.schedule) {
    const { timezone, ...rule } = dto.schedule;
    return { source: 'schedule', id: dto.id, ...rule, timezone, nextFireAt: date(dto.nextFireAt) };
  }
  if (dto.source === 'webhook') return { source: 'webhook', id: dto.id, event: 'webhook_received' };
  if (
    dto.source === 'github' &&
    dto.event !== 'schedule' &&
    dto.event !== 'mail_received' &&
    dto.event !== 'webhook_received' &&
    dto.event !== 'channel_message'
  ) {
    return {
      source: 'github',
      id: dto.id,
      event: dto.event,
      repositories: dto.repositories ?? [],
      filter: filterOf(dto.filter),
    };
  }
  if (dto.source === 'gmail' && dto.event === 'mail_received' && dto.connectionId) {
    return {
      source: 'gmail',
      id: dto.id,
      event: 'mail_received',
      connectionId: dto.connectionId,
      query: dto.query ?? null,
    };
  }
  if (dto.source === 'slack' && dto.event === 'channel_message' && dto.channels?.length) {
    return {
      source: 'slack',
      id: dto.id,
      event: 'channel_message',
      channels: dto.channels,
      author: dto.author ?? null,
      threadReplies: dto.threadReplies ?? false,
    };
  }
  return null;
}

/** A revision's agent, narrowed once: an id this build does not know reads as Claude Code. */
function agentOf(agent: string): AutomationAgentId {
  if (isCodingAgentId(agent)) return agent;
  return (CLOUD_AGENT_IDS as readonly string[]).includes(agent)
    ? (agent as AutomationAgentId)
    : 'claude-code';
}

function toEntity(dto: AutomationResponseDto): AutomationEntity {
  return new AutomationEntity({
    id: dto.id,
    projectId: dto.projectId,
    name: dto.name,
    ownedByMe: dto.ownedByMe,
    status: dto.status,
    pausedAt: date(dto.pausedAt),
    pausedReason: dto.pausedReason ?? null,
    nextRunAt: date(dto.nextRunAt),
    revision: {
      id: dto.revision.id,
      number: dto.revision.number,
      place: dto.revision.place,
      hostId: dto.revision.hostId ?? null,
      agent: agentOf(dto.revision.agent),
      model: dto.revision.model ?? null,
      permission: dto.revision.permission,
      effort: dto.revision.effort ?? null,
      prompt: dto.revision.prompt,
      repositories: dto.revision.repositories,
      createdAt: new Date(dto.revision.createdAt),
    },
    triggers: dto.triggers.flatMap((trigger) => triggerOf(trigger) ?? []),
    overlap: dto.overlap ?? null,
    maxRunsPerHour: dto.maxRunsPerHour ?? null,
    version: dto.version,
    runCount: dto.runCount,
    lastRuns: dto.lastRuns.map((run) => ({
      ...run,
      sessionId: run.sessionId ?? null,
      createdAt: new Date(run.createdAt),
    })),
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
  });
}

function toRunEntity(dto: AutomationRunResponseDto): AutomationRunEntity {
  return new AutomationRunEntity({
    id: dto.id,
    automationId: dto.automationId,
    automationName: dto.automationName,
    automationDeleted: dto.automationDeleted,
    projectId: dto.projectId ?? null,
    status: dto.status,
    outcome: dto.outcome,
    skipReason: dto.skipReason ?? null,
    cause: dto.cause,
    causeSummary: dto.causeSummary,
    title: dto.title,
    sessionId: dto.sessionId ?? null,
    branch: dto.branch ?? null,
    revisionNumber: dto.revisionNumber,
    agent: dto.agent ?? null,
    model: dto.model ?? null,
    hostId: dto.hostId ?? null,
    createdAt: new Date(dto.createdAt),
    startedAt: date(dto.startedAt),
    endedAt: date(dto.endedAt),
    durationMs: dto.durationMs ?? null,
    turn: dto.turn
      ? {
          state: dto.turn.state,
          exitCode: dto.turn.exitCode ?? null,
          result: dto.turn.result ?? null,
          failureDetail: dto.turn.failureDetail ?? null,
          costUsd: dto.turn.costUsd ?? null,
          permissionDenials: dto.turn.permissionDenials,
          prompt: dto.turn.prompt ?? null,
        }
      : null,
  });
}

type TriggerRequest = CreateAutomationRequest['triggers'][number];

function toTriggerRequest(trigger: TriggerInput): TriggerRequest {
  if (trigger.source === 'schedule') {
    return {
      source: 'schedule',
      frequency: trigger.frequency,
      hour: trigger.hour,
      minute: trigger.minute,
      timezone: trigger.timezone,
      ...(trigger.days ? { days: trigger.days } : {}),
      ...(trigger.dayOfMonth !== undefined ? { dayOfMonth: trigger.dayOfMonth } : {}),
      ...(trigger.date ? { date: trigger.date } : {}),
      ...(trigger.expression ? { expression: trigger.expression } : {}),
    };
  }
  if (trigger.source === 'gmail') {
    return {
      source: 'gmail',
      event: trigger.event,
      connectionId: trigger.connectionId,
      query: trigger.query,
    };
  }
  if (trigger.source === 'webhook') return { source: 'webhook', event: trigger.event };
  if (trigger.source === 'slack') {
    return {
      source: 'slack',
      event: trigger.event,
      channels: trigger.channels,
      author: trigger.author,
      threadReplies: trigger.threadReplies,
    };
  }
  return {
    source: 'github',
    event: trigger.event,
    repositories: trigger.repositories,
    filter: trigger.filter,
  };
}

function toCreateRequest(input: AutomationInput): CreateAutomationRequest {
  return {
    projectId: input.projectId,
    repositories: input.repositories,
    place: input.place,
    hostId: input.hostId,
    name: input.name,
    triggers: input.triggers.map(toTriggerRequest),
    prompt: input.prompt,
    agent: input.agent,
    ...(input.launch ? { launch: input.launch } : {}),
  };
}

function toUpdateRequest(input: UpdateAutomationInput): UpdateAutomationRequest {
  const { triggers, ...rest } = input;
  return { ...rest, ...(triggers ? { triggers: triggers.map(toTriggerRequest) } : {}) };
}

/** The automations list's filters, with the one project it may be narrowed to. */
export interface AutomationsFilter extends AutomationListFilter {
  projectId?: string;
}

@injectable()
export class AutomationsRepository {
  /** One page of the session automations, oldest first, as `filter` narrows them. */
  findPage(filter: AutomationsFilter = {}): Promise<AutomationPage> {
    return callApi(AutomationsErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findAutomations({
          query: {
            ...(filter.projectId ? { projectId: filter.projectId } : {}),
            ...(filter.status && filter.status !== 'all' ? { status: filter.status } : {}),
            ...(filter.trigger ? { trigger: filter.trigger } : {}),
            ...(filter.q ? { q: filter.q } : {}),
            ...(filter.page ? { page: filter.page } : {}),
            ...(filter.limit ? { limit: filter.limit } : {}),
          },
        }),
      );
      return {
        items: data.data.map(toEntity),
        total: data.meta.total,
        page: data.meta.page,
        limit: data.meta.limit,
        pages: data.meta.totalPages,
        counts: data.counts,
        facets: data.facets,
      };
    });
  }

  /**
   * Every automation that runs on a schedule and is not paused, page by page
   * at the largest page the API allows, up to {@link SCHEDULE_WALK_PAGES_MAX}
   * pages: the calendar draws each one's runs. The first page failing is the
   * read failing; a later one keeps what was read and says it stopped short.
   */
  findEveryScheduled(): Promise<AutomationWalk> {
    return walkPages({
      readPage: async (cursor?: number) => {
        const page = cursor ?? 1;
        const answer = await this.findPage({
          status: 'active',
          trigger: 'schedule',
          page,
          limit: AUTOMATIONS_MAX_LIMIT,
        });
        return { items: answer.items, next: nextNumberedPage(page, answer) };
      },
      maxPages: SCHEDULE_WALK_PAGES_MAX,
      stoppedShort: AutomationsErrors.SCHEDULES_STOPPED_SHORT,
      keyOf: (automation) => automation.id,
    });
  }

  findById(id: string): Promise<AutomationEntity> {
    return callApi(AutomationsErrors.FETCH_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findAutomation({ path: { id } }));
      return toEntity(data);
    });
  }

  create(input: AutomationInput): Promise<AutomationEntity> {
    return callApi(AutomationsErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createAutomation({ body: toCreateRequest(input) }));
      return toEntity(data);
    });
  }

  update(id: string, input: UpdateAutomationInput): Promise<AutomationEntity> {
    return callApi(AutomationsErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.updateAutomation({
          path: { id },
          body: toUpdateRequest(input),
        }),
      );
      return toEntity(data);
    });
  }

  pause(id: string): Promise<AutomationEntity> {
    return callApi(AutomationsErrors.ACTION_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.pauseAutomation({ path: { id } }));
      return toEntity(data);
    });
  }

  resume(id: string): Promise<AutomationEntity> {
    return callApi(AutomationsErrors.ACTION_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.resumeAutomation({ path: { id } }));
      return toEntity(data);
    });
  }

  duplicate(id: string): Promise<AutomationEntity> {
    return callApi(AutomationsErrors.ACTION_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.duplicateAutomation({ path: { id } }));
      return toEntity(data);
    });
  }

  remove(id: string): Promise<void> {
    return callApi(AutomationsErrors.DELETE_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteAutomation({ path: { id } }));
    });
  }

  /** Run now. The key makes a retried click the same run. */
  run(id: string, idempotencyKey: string): Promise<AutomationRunEntity> {
    return callApi(AutomationsErrors.RUN_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.runAutomation({
          path: { id },
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
      );
      return toRunEntity(data);
    });
  }

  findRuns(filter: RunsFilter): Promise<RunPage> {
    return callApi(AutomationsErrors.FETCH_RUNS_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findAutomationRuns({
          query: {
            ...(filter.automationId ? { automationId: filter.automationId } : {}),
            ...(filter.projectId ? { projectId: filter.projectId } : {}),
            ...(filter.statuses?.length ? { status: filter.statuses.join(',') } : {}),
            ...(filter.window ? { window: filter.window } : {}),
            ...(filter.from && filter.to
              ? { from: filter.from, to: filter.to, timeZone: filter.timeZone }
              : {}),
            ...(filter.page ? { page: filter.page } : {}),
            ...(filter.limit ? { limit: filter.limit } : {}),
          },
        }),
      );
      return {
        items: data.data.map(toRunEntity),
        total: data.meta.total,
        page: data.meta.page,
        limit: data.meta.limit,
        pages: data.meta.totalPages,
        counts: data.counts,
      };
    });
  }

  /**
   * Every run `filter` matches, page by page at the largest page the API
   * allows, up to {@link RUN_WALK_PAGES_MAX} pages. The first page failing is
   * the read failing; a later one keeps the runs read until then and says it
   * stopped short, as reaching the bound does. A run that a newer one pushed
   * onto the next page mid-walk is read once.
   */
  findEveryRun(filter: Omit<RunsFilter, 'page' | 'limit'>): Promise<RunWalk> {
    return walkPages({
      readPage: async (cursor?: number) => {
        const page = cursor ?? 1;
        const answer = await this.findRuns({ ...filter, page, limit: RUN_WALK_PAGE_SIZE });
        return { items: answer.items, next: nextNumberedPage(page, answer) };
      },
      maxPages: RUN_WALK_PAGES_MAX,
      stoppedShort: AutomationsErrors.RUNS_STOPPED_SHORT,
      keyOf: (run) => run.id,
    });
  }

  history(filter: RunHistoryFilter): Promise<RunHistory> {
    return callApi(AutomationsErrors.FETCH_HISTORY_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findRunHistory({
          query: {
            timezone: filter.timezone,
            ...(filter.automationId ? { automationId: filter.automationId } : {}),
            ...(filter.projectId ? { projectId: filter.projectId } : {}),
            ...(filter.days ? { days: filter.days } : {}),
            ...(filter.from && filter.to ? { from: filter.from, to: filter.to } : {}),
          },
        }),
      );
      return data;
    });
  }

  /** What a GitHub card would have matched in the last week, before it is saved. */
  previewTrigger(trigger: Extract<TriggerInput, { source: 'github' }>): Promise<TriggerPreview> {
    return callApi(AutomationsErrors.PREVIEW_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.previewTrigger({
          body: {
            source: 'github',
            event: trigger.event,
            repositories: trigger.repositories,
            filter: trigger.filter,
          },
        }),
      );
      return {
        ...data,
        matches: data.matches.map((match) => ({
          ...match,
          occurredAt: new Date(match.occurredAt),
        })),
      };
    });
  }
}
