/**
 * A browser opens a stream as an `EventSource`, which cannot send the account
 * header, so the console names the account in the stream's query, and account
 * selection reads that query only on the routes in `ACCOUNT_STREAM_ROUTES`.
 * A stream route missing from that list would ignore the query and act as the
 * device's default account. This reads every `@Sse` route from source and
 * fails until the list names it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNT_STREAM_ROUTES } from '../infrastructure/account-selection.adapter';

const SRC = join(__dirname, '..', '..');

function controllers(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : controllers(path);
    return entry.name.endsWith('.controller.ts') ? [path] : [];
  });
}

/** Every `@Sse` route as the API serves it, each `:param` filled in. */
function streamRoutes(): string[] {
  return controllers(SRC).flatMap((file) => {
    const source = readFileSync(file, 'utf8');
    if (!source.includes('@Sse(')) return [];
    const base = /@Controller\('([^']*)'\)/.exec(source)?.[1];
    if (base === undefined) throw new Error(`${file}: no @Controller('…') literal to read`);
    return [...source.matchAll(/@Sse\((?:'([^']*)')?\)/g)].map((match) =>
      ['/api/v1', base, match[1] ?? '']
        .filter(Boolean)
        .join('/')
        .replace(/:[^/]+/g, '00000000-0000-4000-8000-000000000000'),
    );
  });
}

describe('ACCOUNT_STREAM_ROUTES', () => {
  it('names every stream route the API serves', () => {
    const routes = streamRoutes();
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.filter((route) => !ACCOUNT_STREAM_ROUTES.some((r) => r.test(route)))).toEqual([]);
  });
});
