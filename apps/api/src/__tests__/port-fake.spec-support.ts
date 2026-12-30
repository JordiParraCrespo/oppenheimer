import { afterEach, expect, type Mock } from 'vitest';

/**
 * What every typed fake of a port or a collaborator is made of. The fakes live
 * with the module that owns the port (`<module>/__tests__/*.spec-support.ts`),
 * one per port, each listing every method; `port-fakes.spec.ts` holds all of
 * them to the same promises:
 *
 * - a fake is fresh per call, so no test sees another's calls or answers;
 * - only the methods a spec answers do anything. Any other throws, naming the
 *   port and the method, so code that starts reaching somewhere new fails its
 *   spec instead of reading `undefined`;
 * - an answer is checked against the port's own signature, and an answer that
 *   is already a `vi.fn` is kept as it is, so a spec may hold on to it.
 */

/**
 * A port whose every method is a `vi.fn` of that method's own signature.
 * `Plain` names the members that stay as the port declares them: a generic
 * method, whose type parameters a `Mock` cannot carry, or a plain value.
 */
export type PortFake<Port, Plain extends keyof Port = never> = {
  [K in Exclude<keyof Port, Plain>]: Port[K] extends (...args: infer A) => infer R
    ? Mock<(...args: A) => R>
    : never;
} & Pick<Port, Plain>;

const unplanned = new WeakMap<object, string[]>();

/** The throwing answers of one fake of `name`, and the record of the calls that reached them. */
export function fakeOf<Port>(name: string): {
  unexpected: (method: keyof Port & string) => () => never;
  track: <Fake extends object>(fake: Fake) => Fake;
} {
  const calls: string[] = [];
  return {
    unexpected: (method) => (): never => {
      calls.push(`${name}.${method}`);
      throw new Error(`${name}.${method} was called, and this test did not expect it`);
    },
    track: (fake) => {
      unplanned.set(fake, calls);
      return fake;
    },
  };
}

/**
 * The methods no answer was given for that were called on `fake` anyway, as
 * `Port.method`: a call the code under test swallowed (a `finally`, a
 * best-effort catch) still shows here.
 */
export function unexpectedCallsTo(fake: object): string[] {
  return unplanned.get(fake) ?? [];
}

/**
 * Fails each test of the calling file that called a method no answer was
 * given for, even one the code under test swallowed. Call it once at the top
 * of the file; pass each fake through what it returns as the setup makes it.
 */
export function watchUnexpectedCalls(): <T extends object>(fake: T) => T {
  const watched: object[] = [];
  afterEach(() => {
    const calls = watched.splice(0).flatMap(unexpectedCallsTo);
    expect(calls, 'calls no test expected').toEqual([]);
  });
  return (fake) => {
    watched.push(fake);
    return fake;
  };
}
