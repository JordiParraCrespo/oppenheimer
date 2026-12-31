import { dirname } from 'node:path';
import { FileRule } from '../../../lib/rule-check.mjs';

const IMPORT = /import\s*\{([^}]*)\}\s*from\s*'@tanstack\/react-query'/g;
const FENCED = ['useQuery', 'useQueries', 'useSuspenseQuery', 'useSuspenseQueries'];
const WRAPPER = 'query.ts';

/**
 * Every query a frontend package's React layer declares shares entities across
 * refetches (why: `packages/frontend/core/src/react/query.ts`). The core's
 * `useQuery` and `useQueries` apply it, so the fence is on the import.
 */
export class SharedQueries extends FileRule {
  files() {
    return this.tree
      .packageSources('src/react')
      .filter(({ path, name }) => dirname(path).endsWith('/src/react') && name !== WRAPPER);
  }

  *breachesIn({ text }) {
    for (const [, imported] of text.matchAll(IMPORT)) {
      const names = imported.split(',').map((part) => part.trim().replace(/^type\s+/, ''));
      for (const hook of FENCED.filter((fenced) => names.includes(fenced))) {
        yield {
          says: `imports ${hook} from @tanstack/react-query — use the one from @oppenheimer/frontend-core/react, which shares entities across refetches`,
        };
      }
    }
  }
}
