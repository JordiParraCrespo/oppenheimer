import type { PullRequestLane } from '@oppenheimer/shared';

/**
 * Why a pull request is in its lane, as a code the console words: the lane
 * policy decides from what code can read, never from a model.
 */
export type LaneReason =
  | { code: 'risky_path'; path: string }
  | { code: 'large_change'; lines: number }
  | { code: 'docs_tests_config'; files: number }
  | { code: 'small_change'; lines: number; files: number }
  | { code: 'medium_change'; lines: number; files: number }
  /** GitHub did not give the paths, so no risky path can be ruled out: never quick. */
  | { code: 'files_unread'; lines: number };

type LaneReasonFields = {
  [C in LaneReason['code']]: Omit<Extract<LaneReason, { code: C }>, 'code'>;
};

/** What each code carries besides itself, and the kind of value each field is. */
const LANE_REASON_FIELDS: {
  [C in LaneReason['code']]: {
    [F in keyof LaneReasonFields[C]]: LaneReasonFields[C][F] extends string ? 'string' : 'number';
  };
} = {
  risky_path: { path: 'string' },
  large_change: { lines: 'number' },
  docs_tests_config: { files: 'number' },
  small_change: { lines: 'number', files: 'number' },
  medium_change: { lines: 'number', files: 'number' },
  files_unread: { lines: 'number' },
};

/** `value` as a lane reason, or null when it is none: a code unknown here, or one without its fields. */
export function laneReasonOf(value: unknown): LaneReason | null {
  if (typeof value !== 'object' || value === null) return null;
  const reason = value as Record<string, unknown>;
  if (typeof reason.code !== 'string' || !Object.hasOwn(LANE_REASON_FIELDS, reason.code))
    return null;
  const fields = Object.entries(LANE_REASON_FIELDS[reason.code as LaneReason['code']]);
  return fields.every(([field, kind]) => typeof reason[field] === kind)
    ? (value as LaneReason)
    : null;
}

export interface LaneDecision {
  lane: PullRequestLane;
  reason: LaneReason;
}

/** Where a change needs a careful reader whatever its size. */
const RISKY = [
  /(^|\/)(auth|authz|migrations?|deploy|secrets?|security|billing|infra)\//i,
  /^\.github\/workflows\//,
  /(^|\/)protocol\//i,
];
/** Reading that rarely hides a bug: docs, tests, lockfiles and CI configuration. */
const LIGHT = [
  /\.(md|mdx|txt|rst)$/i,
  /(^|\/)docs?\//i,
  /(^|\/)(__tests__|tests?|e2e)\//i,
  /\.(spec|test)\.[a-z]+$/i,
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|go\.sum)$/,
  /(^|\/)\.github\/[^/]+\.ya?ml$/,
];

export const DEEP_LINES = 1000;
const QUICK_LIGHT_LINES = 400;
const QUICK_LINES = 150;
const QUICK_FILES = 5;

/**
 * Deep: a risky path, or over a thousand changed lines. Quick: docs, tests and
 * configuration only, or a small change in few files. Medium: everything else.
 * `null` paths are files GitHub did not give: size alone, and never quick.
 */
export function decideLane(
  paths: readonly string[] | null,
  additions: number,
  deletions: number,
): LaneDecision {
  const lines = additions + deletions;
  if (paths === null) {
    return lines > DEEP_LINES
      ? { lane: 'deep', reason: { code: 'large_change', lines } }
      : { lane: 'medium', reason: { code: 'files_unread', lines } };
  }
  const risky = paths.find((path) => RISKY.some((pattern) => pattern.test(path)));
  if (risky) return { lane: 'deep', reason: { code: 'risky_path', path: riskyDirectory(risky) } };
  if (lines > DEEP_LINES) return { lane: 'deep', reason: { code: 'large_change', lines } };
  if (
    paths.length > 0 &&
    lines <= QUICK_LIGHT_LINES &&
    paths.every((path) => LIGHT.some((p) => p.test(path)))
  ) {
    return { lane: 'quick', reason: { code: 'docs_tests_config', files: paths.length } };
  }
  if (lines <= QUICK_LINES && paths.length <= QUICK_FILES) {
    return { lane: 'quick', reason: { code: 'small_change', lines, files: paths.length } };
  }
  return { lane: 'medium', reason: { code: 'medium_change', lines, files: paths.length } };
}

/** Top-level directories, most-touched first; a file at the root counts as `/`. */
export function foldersOf(paths: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const folder = path.includes('/') ? `${path.split('/')[0]}/` : '/';
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([folder]) => folder);
}

/** `apps/api/src/auth/guard.ts` → `auth/`: the directory the rule matched, as the reader thinks of it. */
function riskyDirectory(path: string): string {
  for (const pattern of RISKY) {
    const match = pattern.exec(path);
    if (match) return match[0].replace(/^\//, '');
  }
  return path;
}

/** A stored lane's reason; one this release does not know, as a newer one may store, reads as size alone. */
export function storedLaneReasonOf(
  value: unknown,
  size: { additions: number; deletions: number },
): LaneReason {
  return laneReasonOf(value) ?? decideLane(null, size.additions, size.deletions).reason;
}
