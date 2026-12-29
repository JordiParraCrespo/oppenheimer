import type { ChipSelectOption } from '@oppenheimer/design-system-web';
import {
  type StartPlace,
  type StartRepository,
  type StartSessionValues,
  shortName,
} from '@oppenheimer/frontend-consumer';
import type { LiveEdit } from '@oppenheimer/frontend-web';
import { type CodingAgentId, isCodingAgentId } from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  AUTOMATION_PLACES,
  type AutomationPlace,
  isVendorPlace,
} from '@oppenheimer/shared/automations';

/**
 * The repository chip's value for "Folder on host" (`repository: null`): a
 * folder session on the host, in the folder picked (`folder`), else the
 * host's home, as Open terminal starts. A cloud starts from a repository.
 */
export const NO_REPOSITORY = 'none';

/** The workspace's repositories beyond the project's: still being read, or a read failed. */
export type RepositoriesStatus = 'loading' | 'failed' | null;

/** Where the reads behind the reachable repositories stand: a failure outranks a pending read. */
export function repositoriesStatusOf(
  reads: readonly { error: unknown; isPending: boolean }[],
): RepositoriesStatus {
  if (reads.some((read) => read.error)) return 'failed';
  return reads.some((read) => read.isPending) ? 'loading' : null;
}

/** The value of the status row `repositoryChipOptions` adds; disabled, so never picked. */
const REPOSITORIES_STATUS = 'repositories-status';

/**
 * The repository chip's rows: "No repository" (offered only where the host runs
 * the session), the repositories, then a disabled row saying the rest are
 * loading or failed, under the ones already listed so those stay pickable.
 */
export function repositoryChipOptions({
  repositories,
  term = '',
  status,
  hostRuns,
  t,
}: {
  repositories: readonly StartRepository[];
  /** The typed search: the chip hands it to the API, so the rows it keeps are narrowed here. */
  term?: string;
  status: RepositoriesStatus;
  hostRuns: boolean;
  t: (key: RepositoryChipCopyKey) => string;
}): ChipSelectOption[] {
  return [
    {
      value: NO_REPOSITORY,
      label: t('tasks.start.noRepository'),
      description: t('tasks.start.noRepositoryDesc'),
      disabled: !hostRuns,
    },
    ...repositories
      .filter((row) => row.fullName.toLowerCase().includes(term.trim().toLowerCase()))
      .map((row) => ({
        value: row.key,
        label: shortName(row.fullName),
        description: `${row.fullName} · ${row.baseBranch}`,
        mono: true,
      })),
    ...(status
      ? [
          {
            value: REPOSITORIES_STATUS,
            label: t(
              status === 'loading'
                ? 'tasks.start.repositoriesLoading'
                : 'tasks.start.repositoriesFailed',
            ),
            disabled: true,
          },
        ]
      : []),
  ];
}

type RepositoryChipCopyKey =
  | 'tasks.start.noRepository'
  | 'tasks.start.noRepositoryDesc'
  | 'tasks.start.repositoriesLoading'
  | 'tasks.start.repositoriesFailed';

function asPlace(value: string): StartPlace | null {
  return (AUTOMATION_PLACES as readonly string[]).includes(value) ? (value as StartPlace) : null;
}

/**
 * The places as the Where chip lists them, from `AUTOMATION_PLACES`: a
 * vendor's is offered once the reader holds a key for it.
 */
export function placeOptions(
  t: (key: PlaceCopyKey) => string,
  connected: (provider: AutomationPlace) => boolean,
) {
  return AUTOMATION_PLACES.map((place) => {
    const copy = PLACE_COPY[place];
    const ready = !isVendorPlace(place) || connected(place);
    return {
      value: place,
      label: t(copy.label),
      disabled: !ready,
      description: t(ready ? copy.description : copy.connect),
    };
  });
}

const PLACE_COPY = {
  host: {
    label: 'tasks.start.placeHost',
    description: 'tasks.start.placeHostDesc',
    connect: 'tasks.start.placeHostDesc',
  },
  'claude-cloud': {
    label: 'tasks.start.placeClaudeCloud',
    description: 'tasks.start.placeClaudeCloudDesc',
    connect: 'tasks.start.placeClaudeCloudDesc',
  },
  cursor: {
    label: 'tasks.start.placeCursor',
    description: 'tasks.start.placeCursorDesc',
    connect: 'tasks.start.placeCursorConnect',
  },
} as const satisfies Record<AutomationPlace, Record<'label' | 'description' | 'connect', string>>;

type PlaceCopyKey =
  (typeof PLACE_COPY)[AutomationPlace][keyof (typeof PLACE_COPY)[AutomationPlace]];

/**
 * What a launch being filled in keeps when its defaults change (a host sleeps,
 * a bot renames the task): once anything was edited, every field stays as
 * shown, since they are one choice (a folder is a host's, a model an agent's)
 * and what starts must be what was read. Untouched, it follows.
 */
export function startHolds({ shown, edited }: LiveEdit<StartSessionValues>) {
  const names = Object.keys(shown) as (keyof StartSessionValues)[];
  return names.some(edited) ? names : [];
}

export function asAgent(value: string): CodingAgentId | null {
  return isCodingAgentId(value) ? value : null;
}

/** The place chip's value for a place and, where it takes one, the host. */
export function whereValue(place: StartPlace, hostId: string | null): string {
  return AUTOMATION_PLACE_RULES[place].host === null || !hostId ? place : `${place}:${hostId}`;
}

/** The place and host a place chip's value names; null for one that names no place. */
export function parseWhere(value: string): { place: StartPlace; hostId: string | null } | null {
  const at = value.indexOf(':');
  const place = asPlace(at === -1 ? value : value.slice(0, at));
  if (!place) return null;
  return { place, hostId: at === -1 ? null : value.slice(at + 1) };
}

/**
 * The place chip's rows, New session's one chip for the host and where on it:
 * a place that needs a host is a row per host ("Mac-Studio" on it, "Mac-Studio ·
 * Claude Code cloud" for a cloud it starts), each
 * with what that host says for the place (its presence, or for a cloud it
 * starts the claude.ai account); a place with none (Cursor's cloud) is one row.
 * A row is disabled when its place or its host cannot start it.
 */
export function whereChipOptions({
  places,
  hosts,
  cloudHosts,
}: {
  places: readonly ChipSelectOption[];
  hosts: readonly ChipSelectOption[];
  cloudHosts: readonly ChipSelectOption[];
}): ChipSelectOption[] {
  return places.flatMap((option) => {
    const place = asPlace(option.value);
    if (!place) return [];
    const rule = AUTOMATION_PLACE_RULES[place];
    if (rule.host === null) return [{ ...option, value: whereValue(place, null) }];
    return (rule.host === 'starts' ? cloudHosts : hosts).map((host) => ({
      value: whereValue(place, host.value),
      // On a host the host is the place; a cloud says whose host starts it.
      label: rule.host === 'runs' ? host.label : `${host.label} · ${option.label}`,
      keywords: [option.label, option.description].filter(Boolean).join(' '),
      description: host.description,
      disabled: Boolean(option.disabled || host.disabled),
    }));
  });
}
