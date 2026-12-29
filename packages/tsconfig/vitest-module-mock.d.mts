/** Matches a call that replaces a module (`vi.mock`, `vi.doMock` and their undoing). */
export declare const MODULE_MOCK: RegExp;

/** Sorts specs, by path from `root`, by whether they replace a module; throws on a mock in a helper. */
export declare function splitByModuleMock(options: {
  root: string;
  include: string[];
  exclude?: string[];
}): { mocking: string[]; plain: string[] };
