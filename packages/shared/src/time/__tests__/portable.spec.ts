/**
 * Proves `@oppenheimer/shared/time` stays portable: nothing under `src/time`
 * imports anything but a sibling, so the console, the phone, the extension and
 * an API domain layer can load it. The regression it catches is an import that
 * brings Nest, TypeORM or a Node built-in into a client.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Duration, Time, TimeArgumentError } from '../index.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('the portable time primitives', () => {
  it('import only each other', () => {
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
    const specifiers = files.flatMap((name) =>
      [
        ...readFileSync(join(dir, name), 'utf8').matchAll(/(?:from|import|require\()\s*'([^']+)'/g),
      ].map((match) => `${name}: ${match[1]}`),
    );
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((line) => !/: \.\/[a-z-]+\.js$/.test(line))).toEqual([]);
  });

  it('refuse bad input with their own error where no host has named one', () => {
    expect(() => Duration.days(Number.NaN)).toThrow(TimeArgumentError);
    expect(() => Time.fromEpochMilliseconds(9e15)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_OUT_OF_RANGE', httpStatus: 400 }),
    );
  });
});
