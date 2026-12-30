/**
 * Screens Claude Code 2.1.358 drew in tmux against a stand-in API on loopback,
 * from the last prompt down, blank rows left out: at work before it has counts
 * to show, trying a refused request again, and back at its prompt.
 */

export const thinking: readonly string[] = [
  '❯ think',
  '✢ Mustering…',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← for agents',
];

export const thinkingNarrow: readonly string[] = [
  '❯ think',
  '✢ Topsy-turvying…',
  '                ◐ medium · /effort',
  '────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────',
  '  ⏵⏵ auto mode on · esc to interr…',
];

export const stoppedAtOnce: readonly string[] = [
  '▎ https://code.claude.com/docs/en/permission-modes',
  '                                                                                ◐ medium · /effort',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '❯\u00a0think',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '  ⏵⏵ auto mode on (shift+tab to cycle)',
];

export const stoppedNarrow: readonly string[] = [
  '▎ rmission-modes',
  '                ◐ medium · /effort',
  '────────────────────────────────────',
  '❯\u00a0think',
  '────────────────────────────────────',
  '  ⏵⏵ auto mode on',
];

export const stoppedMidCommand: readonly string[] = [
  '❯ slow',
  '● Running it.',
  '  No result recorded for 1 call',
  '  ⎿ \u00a0$ for i in $(seq 1 20); do echo line $i; sleep 1; done',
  '  ⎿ \u00a0Interrupted · What should Claude do instead?',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '  ⏸ manual mode on · ? for shortcuts',
];

export const commandRunning: readonly string[] = [
  '❯ slow',
  '● Running it.',
  '● Counting · 4s',
  '  ⎿  $ for i in $(seq 1 20); do echo line $i; sleep 1; done (4s · 4 lines)',
  '     (ctrl+b twice to run in background)',
  '✢ Deciphering… (4s · ↓ 60 tokens)',
  "  tmux focus-events off · add 'set -g focus-events on' to ~/.tmux.conf and reattach for focus tra…",
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '  ⏸ manual mode on · esc to interrupt · ← for agents',
];

export const asking: readonly string[] = [
  '❯ slow',
  '● Running it.',
  '● Counting',
  '  ⎿  $ for i in $(seq 1 20); do echo line $i; sleep 1; done',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  ' Bash command',
  ' Count',
  '╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌',
  ' for i in $(seq 1 20); do echo line $i; sleep 1; done',
  '╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌',
  " A variable in this command can't be checked before it runs",
  ' Do you want to proceed?',
  ' ❯ 1. Yes',
  '   2. Yes, and switch to auto mode · auto mode handles these prompts for you',
  '   3. No',
  ' tab to amend · esc to cancel',
];

export const retrying: readonly string[] = [
  '❯ quota',
  '✻ 429 This request would exceed your rate limit. · retrying in 5s · attempt 4/10',
  '                                                                                ◐ medium · /effort',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← for agents',
];

export const retryingNarrow: readonly string[] = [
  '❯ quota',
  '✻ Rate limited · retrying in 1s · attempt',
  '  3/10',
  '                        ◐ medium · /effort',
  '────────────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────────────',
  '  ⏵⏵ auto mode on · esc to interrupt · ← …',
];

export const retryingWithHint: readonly string[] = [
  '❯ overloaded',
  '✻ 529 Overloaded · retrying in 1s · attempt 3/10',
  '  ⎿ \u00a0If it persists, check your inference gateway (127.0.0.1:8899).',
  '                                                                                ◐ medium · /effort',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '❯\u00a0',
  '────────────────────────────────────────────────────────────────────────────────────────────────────',
  '  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← for agents',
];
