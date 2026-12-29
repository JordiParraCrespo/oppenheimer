#!/usr/bin/env node
// What answers the verification guard's eval check (`.agents/hooks/verification.mjs`)
// besides a green eval, which records itself (`startEvalRecording`). `--help` lists the commands.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommandLine } from '../../.agents/hooks/command-line.mjs';
import { changeFor, record, recorded } from '../../.agents/hooks/verification.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const USAGE = `
node scripts/evals/record.mjs --status         what the branch changes, and whether it is answered
node scripts/evals/record.mjs --skip "<why>"   for a change that no eval can see

Where one can and no model can be reached, the user decides: ask once, and record their
answer as the why.
`;

const { values, positionals } = readCommandLine(USAGE, {
  allowPositionals: true,
  options: { skip: { type: 'string' }, status: { type: 'boolean' } },
});

if (values.status) {
  const change = changeFor(ROOT, 'evals');
  if (!change) console.log('evals: the branch changes nothing agentic');
  else {
    const ok = recorded(ROOT, 'evals').includes(change.fingerprint);
    console.log(
      `evals: ${change.files.length} files (${change.fingerprint}) ${ok ? 'answered' : 'not yet checked'}`,
    );
    for (const file of change.files) console.log(`  ${file}`);
  }
} else if (values.skip !== undefined) {
  // Without quotes the shell hands the reason on word by word.
  const why = [values.skip, ...positionals].join(' ').trim();
  if (!why) {
    console.error('evals: --skip needs the reason, e.g. --skip "renames a mapper"');
    process.exit(2);
  }
  const change = record(ROOT, 'evals', { eval: 'skip', note: why });
  console.log(
    change
      ? `evals: recorded as not needing an eval in ${join(ROOT, '.evals/passed.json')}`
      : 'evals: the branch changes nothing agentic; there is nothing to record',
  );
} else {
  console.error(USAGE.trim());
  process.exit(2);
}
