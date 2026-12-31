import type { BotToolAnswer, BotToolFix } from '../../../../application/tools/bot-tool.factory';
import type { BotStepCause } from '../../../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { type HostOutcome, hostFailure } from '../../domain/hosts/bot-host-failure.policy';
import type { HostSettingsCall } from './bot-host-settings.policy';

/**
 * A program the host's allowlist can name: a bare name found on PATH, or an
 * absolute path. Never a glob, which would let in more than the one program
 * the bot tried.
 */
const PROGRAM = /^(?:[\w@%+=:,.-]+|\/[\w@%+=:,./-]+)$/;

/**
 * The change of the host's switches that would let through what it refused,
 * and why in words for the person: the narrowest one for each refusal that is
 * a switch. Null for any other outcome (a point off the screen, a missing
 * browser), which no switch fixes, and for a program an allowlist cannot name.
 */
export function hostSwitchFix(
  outcome: HostOutcome,
  host: { id: string; name: string },
  program?: string,
): BotToolFix | null {
  if (outcome.kind !== 'failed') return null;
  const fix = switchFor(outcome.code, program);
  if (!fix) return null;
  return {
    tool: 'set_host_settings',
    input: { ...fix.change, host_id: host.id },
    why: `${host.name} refused: ${fix.meaning}.`,
  };
}

/**
 * A host tool's answer: its words, why it failed when it did, and the switch
 * to ask for when that is what refused it. `refusal` is what the tool knows
 * the outcome's code to mean, `program` the one a command would have run.
 */
export function hostAnswer(
  content: string,
  outcome: HostOutcome,
  host: { id: string; name: string },
  { refusal, program }: { refusal?: BotStepCause; program?: string } = {},
): BotToolAnswer {
  return {
    content,
    outcome: hostFailure(outcome, host.name, refusal),
    fix: hostSwitchFix(outcome, host, program),
  };
}

function switchFor(
  code: string | undefined,
  program: string | undefined,
): { change: HostSettingsCall; meaning: string } | null {
  switch (code) {
    case 'COMPUTER_001':
      return {
        change: { computer: 'on' },
        meaning: promptText('computer/tools.refusals-computer-001'),
      };
    case 'BROWSER_001':
      return {
        change: { browser: 'on' },
        meaning: promptText('browser/tools.refusals-browser-001'),
      };
    case 'EXEC_001':
      return program && PROGRAM.test(program)
        ? {
            change: { exec_mode: 'allowlist', exec_allow: [program] },
            meaning: promptText('sessions/tools-host-command.refusals-exec-001'),
          }
        : null;
    case 'EXEC_002':
      return program && PROGRAM.test(program)
        ? {
            change: { exec_allow: [program] },
            meaning: promptText('sessions/tools-host-command.refusals-exec-002'),
          }
        : null;
    case 'EXEC_006':
      return {
        change: { exec_mode: 'full' },
        meaning: promptText('sessions/tools-terminal.refusals-exec-006-meaning'),
      };
    default:
      return null;
  }
}
