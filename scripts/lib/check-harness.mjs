/** For the tests of the checks: a small repository to run one on, and what it said. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Checkout } from './checkout.mjs';

/** A repository that holds `files`, each by its path, and that is gone when the test ends. */
export function checkoutOf(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'a check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    writeFileSync(join(root, path), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return new Checkout(root);
}

/** Runs `check` with a command line: its exit code, and what it wrote to each stream. */
export async function ran(t, check, ...args) {
  const [out, err] = ['log', 'error'].map((stream) => t.mock.method(console, stream, () => {}));
  const said = ({ mock }) => mock.calls.map((call) => call.arguments.join(' ')).join('\n');
  try {
    const code = await check.run(args);
    return { code, out: said(out), err: said(err) };
  } finally {
    out.mock.restore();
    err.mock.restore();
  }
}
