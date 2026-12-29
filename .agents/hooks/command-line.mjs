// For the scripts that are started by hand, here and in `scripts/`.

import { parseArgs } from 'node:util';

/**
 * What the script was started with, as `parseArgs` reads it with `config`.
 * `--help` prints `usage` and ends the run. So does a call that the script does
 * not know, after what is wrong with it: a mistyped flag would otherwise start
 * work that nobody asked for.
 */
export function readCommandLine(usage, config) {
  // `pnpm <script> -- --flag` hands the `--` on, and a flag after one is read as a name.
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const options = { ...config.options, help: { type: 'boolean' } };
  let read;
  try {
    read = parseArgs({ ...config, args, options });
  } catch (error) {
    // Node's second sentence shows a way on through the `--` that was taken out above.
    console.error(`${error.message.split('. ')[0]}\n\n${usage.trim()}`);
    process.exit(2);
  }
  if (!read.values.help) return read;
  console.log(usage.trim());
  process.exit(0);
}
