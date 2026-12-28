import {
  type AutomationAgentId,
  type AutomationEntity,
  type AutomationInput,
  type HostEntity,
  type ProjectEntity,
  parseRepositoryKey,
  repositoryKey,
  type TriggerInput,
  type UpdateAutomationInput,
} from '@oppenheimer/frontend-consumer';
import { addDays } from '@oppenheimer/frontend-web';
import { CODING_AGENTS, type CodingAgentId } from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  AUTOMATION_PLACES,
  type AutomationPlace,
  externalEventDefinition,
  type GithubEventType,
  isVendorPlace,
  type ScheduleFrequency,
  type TriggerFilter,
} from '@oppenheimer/shared/automations';
import { localDate } from '../../../lib/time';

/**
 * `lastDate`, the editor's alone and never sent: the date a one-time schedule
 * had, kept while another frequency is picked, whose rule may not carry one.
 */
export type ScheduleCard = Extract<TriggerInput, { source: 'schedule' }> & {
  key: string;
  lastDate?: string;
};
/**
 * `onAll`, the editor's alone and never sent: the card listens on every
 * repository the automation has, so it follows that set as it changes.
 */
export type GithubCard = Extract<TriggerInput, { source: 'github' }> & {
  key: string;
  onAll: boolean;
};
export type TriggerCard = ScheduleCard | GithubCard;

/**
 * The editor's state apart from the two typed fields (name and prompt, which
 * React Hook Form holds): what is picked, not typed. It is saved whole.
 */
export interface AutomationDraft {
  projectId: string | null;
  /** `repositoryKey`s: the installation and GitHub's id, together. */
  repositoryKeys: string[];
  /** Where each run's session runs: on the host, in Claude Code's cloud from it, or at a vendor. */
  place: AutomationPlace;
  /** The host a run starts on or from; null at a vendor. */
  hostId: string | null;
  agent: AutomationAgentId;
  /** `null` runs the agent's own default. */
  model: string | null;
  triggers: TriggerCard[];
}

/**
 * The agents an automation can run: the API's `automationAgentSupported`,
 * every one with a model to drive, permission levels to set and a task taken
 * on the command line (Qwen Code among them). Not the blank terminal, not Pi, which has no approvals
 * and so no unattended mode the API will save, and not Muse, whose TUI takes
 * no task at launch, so a run's would never reach it.
 */
export const AUTOMATION_AGENTS = (Object.keys(CODING_AGENTS) as CodingAgentId[]).filter(
  (agent) =>
    CODING_AGENTS[agent].models.length > 0 &&
    CODING_AGENTS[agent].launch.permission !== undefined &&
    CODING_AGENTS[agent].launch.prompt !== undefined,
);

let cardSequence = 0;
function nextKey(): string {
  cardSequence += 1;
  return `card-${cardSequence}`;
}

/** GitHub's ids of the draft's repositories: what a GitHub card listens on. */
export function draftRepoIds(draft: Pick<AutomationDraft, 'repositoryKeys'>): number[] {
  return draft.repositoryKeys.flatMap((key) => {
    const ref = parseRepositoryKey(key);
    return ref ? [Number(ref.githubRepoId)] : [];
  });
}

/**
 * A new automation's defaults: the project it was opened for, if any, with
 * its default host and agent. No project is guessed and no repository is
 * picked: those are the reader's to choose in Where it runs.
 */
export function emptyDraft(
  projects: readonly ProjectEntity[],
  hosts: readonly HostEntity[],
  projectId: string | undefined,
): AutomationDraft {
  const named = projects.filter((project) => !project.isUnassigned);
  const project = named.find((candidate) => candidate.id === projectId);
  const agent =
    project?.defaultAgent && AUTOMATION_AGENTS.includes(project.defaultAgent)
      ? project.defaultAgent
      : 'claude-code';
  return {
    projectId: project?.id ?? null,
    repositoryKeys: [],
    place: 'host',
    hostId: project?.defaultHostId ?? hosts[0]?.id ?? null,
    agent,
    model: null,
    triggers: [],
  };
}

export function draftOf(automation: AutomationEntity): AutomationDraft {
  const { revision } = automation;
  return {
    projectId: automation.projectId,
    repositoryKeys: revision.repositories.map((repository) =>
      repositoryKey({
        installationId: repository.installationId,
        githubRepoId: repository.githubRepoId,
      }),
    ),
    place: revision.place,
    hostId: revision.hostId,
    agent: revision.agent,
    model: revision.model,
    // A mail, Slack or webhook trigger belongs to a bot's routine, which this editor never opens.
    triggers: automation.triggers.flatMap((trigger): TriggerCard[] => {
      const repositoryCount = revision.repositories.length;
      if (trigger.source === 'schedule') {
        const { id: _id, nextFireAt: _next, ...rule } = trigger;
        return [{ ...rule, key: nextKey() }];
      }
      if (trigger.source !== 'github') return [];
      return [
        {
          source: 'github',
          event: trigger.event,
          repositories: trigger.repositories.map(Number),
          filter: trigger.filter,
          key: nextKey(),
          onAll: trigger.repositories.length >= repositoryCount,
        },
      ];
    }),
  };
}

/**
 * A schedule card of a frequency, carrying only the fields that frequency
 * reads — the API refuses the others, so a stored rule says exactly what it
 * does. Switching frequency keeps the time, and the date for a switch back.
 */
export function withFrequency(
  card: Pick<ScheduleCard, 'hour' | 'minute' | 'timezone' | 'key'> & Partial<ScheduleCard>,
  frequency: ScheduleFrequency,
  now: number,
): ScheduleCard {
  const lastDate = card.date ?? card.lastDate;
  const base = {
    source: 'schedule' as const,
    frequency,
    hour: card.hour,
    minute: card.minute,
    timezone: card.timezone,
    key: card.key,
    ...(lastDate ? { lastDate } : {}),
  };
  if (frequency === 'weekly') return { ...base, days: card.days?.length ? card.days : [1] };
  if (frequency === 'monthly') return { ...base, dayOfMonth: card.dayOfMonth ?? 1 };
  if (frequency === 'once') {
    return { ...base, date: lastDate ?? addDays(localDate(now, card.timezone), 1) };
  }
  return base;
}

/** A new schedule card: 09:00 in the viewer's zone. */
export function scheduleCard(frequency: ScheduleFrequency, now: number, timezone: string) {
  return withFrequency({ hour: 9, minute: 0, timezone, key: nextKey() }, frequency, now);
}

/** A copy of a trigger card under its own key, for Duplicate. */
export function duplicateCard<Card extends TriggerCard>(card: Card): Card {
  return { ...structuredClone(card), key: nextKey() };
}

/** The filter a new card of this event starts with ("main" for a pull request's base). */
export function defaultFilter(event: GithubEventType): TriggerFilter {
  return externalEventDefinition('github', event)?.defaultFilter ?? { op: 'any' };
}

export function githubCard(event: GithubEventType, repositories: number[]): GithubCard {
  return {
    source: 'github',
    event,
    repositories,
    filter: defaultFilter(event),
    key: nextKey(),
    onAll: true,
  };
}

/**
 * Keeps each GitHub card inside the automation's repositories after the set
 * changes: a card on all of them follows the set, a narrowed card loses a
 * repository that left, and a card left with none listens on all of them
 * rather than on nothing.
 */
export function fitCards(triggers: TriggerCard[], repositories: number[]): TriggerCard[] {
  return triggers.map((card) => {
    if (card.source !== 'github') return card;
    const kept = card.repositories.filter((id) => repositories.includes(id));
    return card.onAll || !kept.length
      ? { ...card, repositories, onAll: true }
      : { ...card, repositories: kept };
  });
}

/** What still blocks each step, or `null` when it is complete. */
export type DraftGap = 'name' | 'prompt' | 'trigger' | 'where' | null;

/** The first thing the draft still lacks, in the order the steps ask for it. */
export function firstGap(
  taskGap: 'name' | 'prompt' | null,
  done: { trigger: boolean; where: boolean },
): DraftGap {
  if (taskGap) return taskGap;
  if (!done.trigger) return 'trigger';
  return done.where ? null : 'where';
}

export function whereGap(draft: AutomationDraft): DraftGap {
  const placed = isVendorPlace(draft.place) || Boolean(draft.hostId);
  return draft.projectId && draft.repositoryKeys.length && placed ? null : 'where';
}

/**
 * What picking a place changes: a vendor runs its own agent with no host;
 * Claude Code's cloud runs Claude Code from a host; a host runs the agent
 * picked before, or the project's. A model another agent named is dropped.
 */
export function placePatch(
  draft: Pick<AutomationDraft, 'agent' | 'hostId' | 'model'>,
  place: AutomationPlace,
  fallbackHostId: string | null,
): Pick<AutomationDraft, 'place' | 'agent' | 'hostId' | 'model'> {
  const rule = AUTOMATION_PLACE_RULES[place];
  const agent: AutomationAgentId =
    rule.agent ?? (isAutomationAgent(draft.agent) ? draft.agent : 'claude-code');
  return {
    place,
    agent,
    hostId: rule.host === null ? null : (draft.hostId ?? fallbackHostId),
    model: agent === draft.agent ? draft.model : null,
  };
}

/**
 * The places as Runs in lists them, from `AUTOMATION_PLACES`: a vendor's is
 * offered once the reader holds a key for it, and stays offered to an
 * automation already there.
 */
export function placeOptions(
  t: (key: PlaceCopyKey) => string,
  connected: (provider: AutomationPlace) => boolean,
  current: AutomationPlace,
) {
  return AUTOMATION_PLACES.map((place) => {
    const copy = PLACE_COPY[place];
    const ready = !isVendorPlace(place) || connected(place);
    return {
      value: place,
      label: t(copy.label),
      // Picking it with no key would save an automation that pauses on its first run.
      disabled: !ready && place !== current,
      description: t(ready ? copy.description : copy.connect),
    };
  });
}

const PLACE_COPY = {
  host: {
    label: 'automations.editor.placeHost',
    description: 'automations.editor.placeHostDesc',
    connect: 'automations.editor.placeHostDesc',
  },
  'claude-cloud': {
    label: 'automations.editor.placeClaudeCloud',
    description: 'automations.editor.placeClaudeCloudDesc',
    connect: 'automations.editor.placeClaudeCloudDesc',
  },
  cursor: {
    label: 'automations.editor.placeCursor',
    description: 'automations.editor.placeCursorDesc',
    connect: 'automations.editor.placeCursorConnect',
  },
} as const satisfies Record<AutomationPlace, Record<'label' | 'description' | 'connect', string>>;

type PlaceCopyKey =
  (typeof PLACE_COPY)[AutomationPlace][keyof (typeof PLACE_COPY)[AutomationPlace]];

/** Whether a revision's agent is one a host runs: the editor's agent picker offers only these. */
export function isAutomationAgent(agent: AutomationAgentId): agent is CodingAgentId {
  return (AUTOMATION_AGENTS as readonly string[]).includes(agent);
}

function stripKey(card: TriggerCard): TriggerInput {
  if (card.source === 'github') {
    const { key: _key, onAll: _onAll, ...trigger } = card;
    return trigger;
  }
  const { key: _key, lastDate: _lastDate, ...trigger } = card;
  return trigger;
}

function repositoriesOf(draft: AutomationDraft): AutomationInput['repositories'] {
  return draft.repositoryKeys.flatMap((key) => {
    const ref = parseRepositoryKey(key);
    return ref
      ? [{ installationId: ref.installationId, githubRepoId: Number(ref.githubRepoId) }]
      : [];
  });
}

export function toCreateInput(
  draft: AutomationDraft,
  task: { name: string; prompt: string },
): AutomationInput | null {
  const vendor = isVendorPlace(draft.place);
  if (!draft.projectId || (!vendor && !draft.hostId)) return null;
  return {
    projectId: draft.projectId,
    repositories: repositoriesOf(draft),
    place: draft.place,
    hostId: vendor ? null : draft.hostId,
    name: task.name,
    prompt: task.prompt,
    agent: draft.agent,
    triggers: draft.triggers.map(stripKey),
    ...(draft.model ? { launch: { model: draft.model } } : {}),
  };
}

/**
 * The save request for an edit: the whole draft at the version the editor
 * loaded, so a save over another tab's is refused rather than winning.
 */
export function toUpdateInput(
  draft: AutomationDraft,
  task: { name: string; prompt: string },
  version: number,
): UpdateAutomationInput | null {
  const input = toCreateInput(draft, task);
  if (!input) return null;
  const { launch: _launch, ...rest } = input;
  // The API keeps a model only while one is sent; an edit that picked the
  // default sends none, which clears it.
  return { ...rest, launch: draft.model ? { model: draft.model } : {}, version };
}
