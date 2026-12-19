import type { KpiFamily } from '@oppenheimer/design-system-web';
import {
  BatteryFull,
  Blocks,
  CalendarClock,
  CircleCheck,
  CircleDollarSign,
  CircleX,
  Coins,
  Cpu,
  DatabaseZap,
  FileText,
  Gauge,
  GitPullRequest,
  Hourglass,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  MessageSquareReply,
  MessagesSquare,
  PackagePlus,
  Play,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  Wallet,
  Workflow,
  Wrench,
} from '@oppenheimer/design-system-web/icons';
import type { ParseKeys } from 'i18next';

/**
 * A headline tile's look, held once for the tile and its placeholder: its
 * label, the family its accent names, its icon, and whether the read carries
 * the figure's values by day to draw beside it. A figure whose read has no
 * series (a median over the range, a count of things now) draws none.
 */
export interface KpiFigure {
  label: ParseKeys;
  family: KpiFamily;
  icon: LucideIcon;
  sparkline: boolean;
}

export const OVERVIEW_FIGURES = {
  attended: { label: 'analytics.cards.attended', family: 'time', icon: Timer, sparkline: true },
  tokens: { label: 'analytics.cards.tokens', family: 'spend', icon: Coins, sparkline: true },
  cost: { label: 'analytics.cards.cost', family: 'spend', icon: CircleDollarSign, sparkline: true },
  sevenDay: {
    label: 'analytics.cards.sevenDay',
    family: 'limit',
    icon: CalendarClock,
    sparkline: false,
  },
  open: { label: 'analytics.cards.open', family: 'time', icon: Hourglass, sparkline: true },
  messages: {
    label: 'analytics.cards.messages',
    family: 'activity',
    icon: MessageSquare,
    sparkline: false,
  },
  tools: { label: 'analytics.cards.tools', family: 'activity', icon: Wrench, sparkline: false },
  fiveHour: { label: 'analytics.cards.fiveHour', family: 'limit', icon: Gauge, sparkline: false },
} as const satisfies Record<string, KpiFigure>;

export const MODEL_FIGURES = {
  used: { label: 'analytics.ai.models.used', family: 'activity', icon: Cpu, sparkline: false },
  top: { label: 'analytics.ai.models.top', family: 'spend', icon: Sparkles, sparkline: true },
  cost: { label: 'analytics.cards.cost', family: 'spend', icon: CircleDollarSign, sparkline: true },
  cacheHit: {
    label: 'analytics.ai.efficiency.cacheHit',
    family: 'outcome',
    icon: DatabaseZap,
    sparkline: false,
  },
} as const satisfies Record<string, KpiFigure>;

export const TOOL_FIGURES = {
  calls: { label: 'analytics.cards.tools', family: 'activity', icon: Wrench, sparkline: true },
  failed: { label: 'analytics.ai.tools.failed', family: 'outcome', icon: CircleX, sparkline: true },
  used: { label: 'analytics.ai.tools.used', family: 'activity', icon: Blocks, sparkline: false },
  newTools: {
    label: 'analytics.ai.tools.newTools',
    family: 'activity',
    icon: PackagePlus,
    sparkline: false,
  },
} as const satisfies Record<string, KpiFigure>;

export const LIMIT_FIGURES = {
  weekUsed: {
    label: 'analytics.ai.limits.weekUsed',
    family: 'limit',
    icon: CalendarClock,
    sparkline: true,
  },
  pace: { label: 'analytics.ai.limits.pace', family: 'limit', icon: Gauge, sparkline: false },
  runsOut: {
    label: 'analytics.ai.limits.runsOut',
    family: 'limit',
    icon: Hourglass,
    sparkline: false,
  },
  windowsFull: {
    label: 'analytics.ai.limits.windowsFull',
    family: 'limit',
    icon: BatteryFull,
    sparkline: false,
  },
} as const satisfies Record<string, KpiFigure>;

export const SUBSCRIPTION_FIGURES = {
  spent: {
    label: 'analytics.ai.subscriptions.spent',
    family: 'spend',
    icon: Wallet,
    sparkline: false,
  },
  monthly: {
    label: 'analytics.ai.subscriptions.monthly',
    family: 'spend',
    icon: Receipt,
    sparkline: false,
  },
  next: {
    label: 'analytics.ai.subscriptions.next',
    family: 'time',
    icon: RefreshCw,
    sparkline: false,
  },
  value: {
    label: 'analytics.ai.subscriptions.value',
    family: 'outcome',
    icon: Scale,
    sparkline: false,
  },
} as const satisfies Record<string, KpiFigure>;

export const SESSION_FIGURES = {
  waited: {
    label: 'analytics.sessions.cards.waited',
    family: 'time',
    icon: Hourglass,
    sparkline: true,
  },
  answer: {
    label: 'analytics.sessions.cards.answer',
    family: 'time',
    icon: MessageSquareReply,
    sparkline: true,
  },
  working: {
    label: 'analytics.sessions.cards.working',
    family: 'time',
    icon: Timer,
    sparkline: true,
  },
  started: {
    label: 'analytics.sessions.cards.started',
    family: 'activity',
    icon: Play,
    sparkline: true,
  },
  failedStarts: {
    label: 'analytics.sessions.cards.failedStarts',
    family: 'outcome',
    icon: CircleX,
    sparkline: true,
  },
  restarts: {
    label: 'analytics.sessions.cards.restarts',
    family: 'outcome',
    icon: RotateCcw,
    sparkline: false,
  },
  perTask: {
    label: 'analytics.sessions.cards.perTask',
    family: 'activity',
    icon: ListChecks,
    sparkline: false,
  },
  pulls: {
    label: 'analytics.sessions.cards.pulls',
    family: 'outcome',
    icon: GitPullRequest,
    sparkline: false,
  },
} as const satisfies Record<string, KpiFigure>;

export const BOT_FIGURES = {
  turns: {
    label: 'analytics.bots.cards.turns',
    family: 'activity',
    icon: MessagesSquare,
    sparkline: true,
  },
  endedWell: {
    label: 'analytics.bots.cards.endedWell',
    family: 'outcome',
    icon: CircleCheck,
    sparkline: false,
  },
  cost: {
    label: 'analytics.bots.cards.cost',
    family: 'spend',
    icon: CircleDollarSign,
    sparkline: false,
  },
  approvals: {
    label: 'analytics.bots.cards.approvals',
    family: 'activity',
    icon: ShieldCheck,
    sparkline: false,
  },
  decide: { label: 'analytics.bots.cards.decide', family: 'time', icon: Timer, sparkline: false },
  goals: { label: 'analytics.bots.cards.goals', family: 'outcome', icon: Target, sparkline: false },
  runs: { label: 'analytics.bots.cards.runs', family: 'activity', icon: Workflow, sparkline: true },
  artifacts: {
    label: 'analytics.bots.cards.artifacts',
    family: 'outcome',
    icon: FileText,
    sparkline: false,
  },
} as const satisfies Record<string, KpiFigure>;

/**
 * Several per-day series added day by day, `days` long: the sessions' and the
 * bots' calls, a day's starts by origin. A series shorter than the range adds
 * nothing to the days it lacks.
 */
export function sumByDay(days: number, rows: readonly (readonly number[])[]): number[] {
  return Array.from({ length: days }, (_, i) => rows.reduce((sum, row) => sum + (row[i] ?? 0), 0));
}
