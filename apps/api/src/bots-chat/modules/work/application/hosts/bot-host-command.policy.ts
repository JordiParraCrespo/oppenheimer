import { commandLine } from '@oppenheimer/shared/text';
import type {
  HostExecOutcome,
  HostExecRun,
} from '../../../../../sessions/modules/host-access/application/host-exec.port';
import { causeOf } from '../../../../domain/messages/bot-step-cause.policy';
import {
  type BotStepOutcome,
  failedBecause,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, fenceUntrusted } from '../../../../domain/tools/bot-tool-text.policy';
import {
  type HostRefusals,
  hostFailure,
  refusalIn,
  refusalSaid,
} from '../../domain/hosts/bot-host-failure.policy';

/**
 * What each of the runner's refusals means, said plainly, so the bot does
 * not guess (EXEC_001 read as "not on the list" sends the person to the
 * wrong fix), and the next step for it.
 */
const REFUSALS: HostRefusals<{ meaning: string; advice: string }> = {
  EXEC_001: {
    meaning: promptText('sessions/tools-host-command.refusals-exec-001'),
    advice: promptText('sessions/tools-host-command.refusals-exec-001-advice'),
  },
  EXEC_002: {
    meaning: promptText('sessions/tools-host-command.refusals-exec-002'),
    advice: promptText('sessions/tools-host-command.refusals-exec-002-advice'),
  },
  EXEC_003: {
    meaning: promptText('sessions/tools-host-command.refusals-exec-003'),
    advice: promptText('sessions/tools-host-command.refusals-exec-003-advice'),
  },
  EXEC_004: {
    meaning: promptText('sessions/tools-host-command.refusals-exec-004'),
    advice: promptText('sessions/tools-host-command.refusals-exec-004-advice'),
  },
  EXEC_005: {
    meaning: promptText('sessions/tools-host-command.refusals-exec-005'),
    advice: promptText('sessions/tools-host-command.refusals-exec-005-advice'),
  },
};

/** How much of the command line a Needs input card shows. */
const SUMMARY_MAX = 200;

/** The Needs input card's line for a `run_command` call: "Run `python3 report.py` on build-02". */
export function hostCommandSummary(argv: readonly string[], host: string, cwd?: string): string {
  const line = cut(commandLine(argv), SUMMARY_MAX);
  return `Run \`${line}\` on ${host}${cwd ? ` in ${cut(cwd, SUMMARY_MAX)}` : ''}`;
}

function howItEnded(run: HostExecRun): string {
  if (run.timedOut) return promptText('sessions/tools-host-command.stopped-at-timeout');
  return run.exitCode === null ? 'Ended by a signal.' : `Exit code ${run.exitCode}.`;
}

/**
 * What a `run_command` call came to, in words the model reads. A run is an
 * answer whatever its exit code; the output is fenced as data, since what a
 * program prints is outside text. A refusal by the host says who can change
 * it, so the bot passes it on instead of trying around it.
 */
export function describeHostCommand(outcome: HostExecOutcome, host: string): string {
  switch (outcome.kind) {
    case 'ran': {
      const { run } = outcome;
      const lines = [`Ran on ${host} in ${run.cwd} (${run.durationMs} ms). ${howItEnded(run)}`];
      lines.push(stream('stdout', run.stdout, run.stdoutTruncated));
      lines.push(stream('stderr', run.stderr, run.stderrTruncated));
      return lines.join('\n\n');
    }
    case 'host_offline':
      return promptText('sessions/tools-host-command.host-offline', { host });
    case 'not_supported':
      return promptText('sessions/tools-host-command.describe-host-command-runner-too-old', {
        host,
      });
    case 'timed_out':
      return promptText('sessions/tools-host-command.describe-host-command-did-answer-time', {
        host,
      });
    case 'failed': {
      const known = refusalSaid(REFUSALS, outcome.code);
      return promptText('sessions/tools-host-command.host-refused', {
        host,
        code: outcome.code,
        meaning: known ? `: ${known.meaning}` : '',
        detail: outcome.detail ?? 'no reason given',
        advice: known?.advice ?? promptText('sessions/tools-host-command.refusal-advice-other'),
      });
    }
  }
}

/** Why a command did not do its work, for the person's chat; null when it ended well. */
export function hostCommandFailure(outcome: HostExecOutcome, host: string): BotStepOutcome | null {
  if (outcome.kind === 'failed') {
    return hostFailure(outcome, host, refusalIn(REFUSALS, outcome));
  }
  if (outcome.kind !== 'ran') return hostFailure(outcome, host);
  const { timedOut, exitCode } = outcome.run;
  if (timedOut) return failedBecause(causeOf('timeLimit'));
  if (exitCode === null) return failedBecause(causeOf('signal'));
  return exitCode === 0 ? null : failedBecause(causeOf('exitCode', { exit: String(exitCode) }));
}

function stream(name: 'stdout' | 'stderr', text: string, truncated?: boolean): string {
  if (text === '') return `${name}: (empty)`;
  const note = truncated ? ' (only its last 32 KB)' : '';
  return `${name}${note}:\n${fenceUntrusted('command_output', text)}`;
}
