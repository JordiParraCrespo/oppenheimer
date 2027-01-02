/**
 * What Zod's own `uuid()`, `datetime()` and `url()` take changes from one release to the next, and
 * they refuse ids and instants that the API has always taken: `schemas/scalars.ts` says what a
 * contract takes. On the runner's link an email is pinned as well, since runners that are already
 * installed hold its pattern.
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';

const LINK = 'packages/shared/src/protocol/';
/** Pins an email as Zod's own `email()` with a pattern of ours. */
const LINK_FORMATS = `${LINK}formats.ts`;

/** What is shared, and the few requests whose schema only the API has. */
const IS_CONTRACT = /^packages\/shared\/src\/|^apps\/api\/src\/.*\.request\.dto\.ts$/;

const OWN_IN_A_CONTRACT = ['uuid', 'datetime', 'url'];
const OWN_ON_THE_LINK = [...OWN_IN_A_CONTRACT, 'email'];

export default {
  rule: 'packages/shared/AGENTS.md#What lives here',
  fix:
    'Take `uuidSchema`, `instantSchema`, `offsetInstantSchema`, `rfc3339InstantSchema` or `absoluteUrlSchema` from `packages/shared/src/schemas/scalars.ts`, as `mail.schema.ts` beside it does, and after a `.trim()` with `.pipe(absoluteUrlSchema)`. ' +
    'In `src/protocol/` a uuid, an instant and an email are `wireUuid()`, `wireInstant()` and `wireEmail()` of its `formats.ts`.',
  reads: (path) => IS_CONTRACT.test(path) && isProduction(path) && path !== LINK_FORMATS,
  on: {
    CallExpression({ expression: callee }, { path, hit }) {
      if (!ts.isPropertyAccessExpression(callee)) return;
      const formats = path.startsWith(LINK) ? OWN_ON_THE_LINK : OWN_IN_A_CONTRACT;
      const { text } = callee.name;
      if (formats.includes(text)) hit(callee.name, `Zod's own \`${text}()\``);
    },
  },
};
