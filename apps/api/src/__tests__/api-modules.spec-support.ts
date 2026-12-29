import { createRequire } from 'node:module';

/** What a module of the API is, from the one file that the import rules and the checks read too. */
export const { MODULE, moduleOf, modulesIn } = createRequire(__filename)(
  '@oppenheimer/tsconfig/depcruise/api-modules.cjs',
) as {
  /** Its path under `src/`, in a pattern. */
  MODULE: string;
  /** Its path under `src/`, of a file by its path from the API. */
  moduleOf: (path: string) => string | undefined;
  /** Every one, by its path under this `src/`. */
  modulesIn: (src: string) => string[];
};
