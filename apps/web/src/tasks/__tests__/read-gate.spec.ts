import { describe, expect, it, vi } from 'vitest';
import { readGate } from '../lib/read-gate';

const read = (isError = false) => ({ isError, error: null, refetch: vi.fn() });

/** A form drawn before a read it needs answers resets what was typed, or files it elsewhere. */
describe('readGate', () => {
  it('waits for a needed read, and not for one whose answer is at hand', () => {
    expect(readGate([{ needed: true, pending: true, read: read() }]).waiting).toBe(true);
    expect(readGate([{ needed: false, pending: true, read: read() }]).waiting).toBe(false);
  });

  it('names the first needed read that failed, never one the form does without', () => {
    const [spare, first, second] = [read(true), read(true), read(true)];
    const { failed } = readGate([
      { needed: false, pending: false, read: spare },
      { needed: true, pending: false, read: first },
      { needed: true, pending: false, read: second },
    ]);
    expect(failed).toBe(first);
  });
});
