import {
  type ChatPendingPermission,
  dismissalOf,
  type PermissionChoice,
} from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/** The card's words for each kind of row; an "always" or a "decline" row adds the agent's own after. */
const LABELS = {
  once: 'sessions.chat.permission.allowOnce',
  always: 'sessions.chat.permission.alwaysAllow',
  decline: 'sessions.chat.permission.deny',
  deny: 'sessions.chat.permission.deny',
  back: 'sessions.chat.permission.back',
  mode: 'sessions.chat.permission.allowOnce',
} as const;

const TONES = {
  once: 'primary',
  always: 'default',
  decline: 'default',
  deny: 'danger',
  back: 'default',
  mode: 'default',
} as const;

/** The question the card asks, by the kind of call; the agent's own when it names none. */
const TITLES = {
  command: 'sessions.chat.permission.command',
  edit: 'sessions.chat.permission.edit',
  write: 'sessions.chat.permission.write',
  web: 'sessions.chat.permission.web',
} as const;

/** The question the card asks. */
export function permissionTitle({ call, prompt }: ChatPendingPermission, t: TFunction): string {
  if (!call) return prompt.title;
  if (call.kind in TITLES) return t(TITLES[call.kind as keyof typeof TITLES]);
  return t('sessions.chat.permission.tool');
}

/** One row of the card, in its own words. */
export function permissionRow(choice: PermissionChoice, agent: string, t: TFunction) {
  return {
    // A refusal that lets the agent go on is said in the agent's words where
    // it has any of its own, so it reads apart from Deny.
    label: choice.kind === 'decline' && choice.words ? choice.words : t(LABELS[choice.kind]),
    description: rowDescription(choice, agent, t),
    tone: TONES[choice.kind],
  };
}

function rowDescription(choice: PermissionChoice, agent: string, t: TFunction) {
  if (choice.kind === 'deny') return t('sessions.chat.permission.denyHint', { agent });
  return choice.kind === 'always' ? (choice.words ?? undefined) : undefined;
}

/**
 * The line at the card's foot: where the answer stands once a row is picked,
 * before that a caution over a command that can lose work, else the keys.
 */
export function permissionStatus(
  {
    choices,
    picked,
    opening,
    caution,
    agent,
  }: {
    choices: readonly PermissionChoice[];
    picked: number | null;
    opening: boolean;
    caution: boolean;
    agent: string;
  },
  t: TFunction,
): string {
  const kind = choices.find((choice) => choice.option === picked)?.kind;
  if (kind && opening) return t('sessions.chat.permission.opening');
  if (kind === 'decline') return t('sessions.chat.permission.declined', { agent });
  if (kind && kind !== 'back') {
    return kind === 'once' || kind === 'always'
      ? t('sessions.chat.permission.allowed', { agent })
      : t('sessions.chat.permission.denied', { agent });
  }
  if (caution) return t('sessions.chat.permission.caution');
  const keys = { first: 1, last: choices.length };
  const goesBack = dismissalOf(choices)?.kind === 'back';
  return t(goesBack ? 'sessions.chat.permission.keysBack' : 'sessions.chat.permission.keys', keys);
}
