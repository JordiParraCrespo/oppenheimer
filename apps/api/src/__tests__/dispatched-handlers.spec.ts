import { globSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A command or a query with no handler in any module's providers compiles, passes
 * every spec that fakes the bus, and fails the first time a person or a tick sends
 * it. So each one the API makes is held to a handler that a module lists.
 *
 * A source scan, like `route-policy-coverage.spec.ts`: booting the app needs a
 * database, Redis and a populated `.env`.
 */
const SRC = join(__dirname, '..');

type Sources = Record<string, string>;

const production: Sources = Object.fromEntries(
  globSync('**/*.ts', { cwd: SRC })
    .filter((file) => !/__tests__|\.spec/.test(file))
    .map((file) => [file, readFileSync(join(SRC, file), 'utf8')]),
);

/** What is sent on a bus, `Name (file)`, and has no handler that a module provides. */
function unhandled(sources: Sources): string[] {
  const files = Object.entries(sources);
  const handlerOf = new Map(
    files.flatMap(([, text]) =>
      [...text.matchAll(/@(?:Command|Query)Handler\((\w+)\)[\s\S]*?export class (\w+)/g)].map(
        ([, message, handler]) => [message, handler] as const,
      ),
    ),
  );
  // Without the imports: a handler imported and never listed is not provided.
  const listed = new Set(
    files
      .filter(([file]) => file.endsWith('.module.ts'))
      .flatMap(([, text]) => text.replace(/^import [\s\S]*?;$/gm, '').match(/\w+Handler\b/g)),
  );
  return files.flatMap(([file, text]) =>
    [...new Set([...text.matchAll(/new (\w+(?:Command|Query))\(/g)].map(([, name]) => name))]
      .filter((name) => !listed.has(handlerOf.get(name) ?? ''))
      .map((name) => `${name} (${basename(file)})`),
  );
}

describe('the commands and queries the API sends', () => {
  it('finds them', () => {
    // A scan that silently matches nothing would pass the assertion below.
    const sent = Object.values(production)
      .join('\n')
      .match(/new \w+Command\(/g);
    expect(sent?.length).toBeGreaterThan(200);
  });

  it('each have a handler that a module provides', () => {
    expect(unhandled(production)).toEqual([]);
  });

  it('are found missing without a handler, and with one only imported by its module', () => {
    const handler = '@CommandHandler(TickCommand)\nexport class TickCommandHandler {}';
    const sends = 'bus.execute(new TickCommand({ now }))';
    const imports = "import { TickCommandHandler } from './tick.command-handler';\n";
    const missing = ['TickCommand (tick.processor.ts)'];

    expect(unhandled({ 'tick.processor.ts': sends })).toEqual(missing);
    expect(
      unhandled({ 'tick.processor.ts': sends, 'h.ts': handler, 'tick.module.ts': imports }),
    ).toEqual(missing);
    expect(
      unhandled({
        'tick.processor.ts': sends,
        'h.ts': handler,
        'tick.module.ts': `${imports}const handlers = [TickCommandHandler];`,
      }),
    ).toEqual([]);
  });
});
