import { describe, expect, it } from 'vitest';
import { commandLine } from '../command-line';

/** What breaks this: an argument with a space or a quote reading as two, so the line you approve is not what runs. */
describe('commandLine', () => {
  it('writes a program and its arguments as a shell would need them typed', () => {
    expect(commandLine(['pnpm', 'test', '--grep=a/b'])).toBe('pnpm test --grep=a/b');
    expect(commandLine(['echo', 'a b', "it's", ''])).toBe("echo 'a b' 'it'\\''s' ''");
  });
});
