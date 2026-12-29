/**
 * Which hooks a form or a component may call, asked of files held in memory:
 * the module `things` of an app at `app/`, and the platform kits beside it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readsThroughHook } from './reading-hooks.mjs';

const THINGS = 'app/src/things';
const KIT = 'packages/frontend';

/** What is said of one file of `things`, with the files that its imports lead to. */
function said(path, source, files) {
  const all = { [`${THINGS}/${path}`]: source, ...files };
  const read = (file) => all[file];
  return readsThroughHook(`${THINGS}/${path}`, { alias: 'app/src', packages: KIT, read });
}

const taking = (name, from) => `import { ${name} } from '${from}';\n`;
const row = (name, from, files) => said('components/thing-row.tsx', taking(name, from), files);

test('a form or a component that calls a hook which reads the API or the address is told so', () => {
  for (const port of [
    '@oppenheimer/frontend-core',
    '@oppenheimer/frontend-core/react',
    '@oppenheimer/frontend-consumer/react',
    '@tanstack/react-router',
    'expo-router',
  ]) {
    const files = { [`${THINGS}/hooks/use-thing.ts`]: taking('useThings', port) };
    assert.match(
      row('useThing', '../hooks/use-thing', files),
      /^calls use-thing, which reads/,
      port,
    );
  }
});

test('so is one whose hook reads through a second one, by any path, in a circle too', () => {
  const files = {
    [`${THINGS}/hooks/use-tab.tsx`]: taking('useLinked', './use-linked'),
    [`${THINGS}/hooks/use-linked.ts`]:
      taking('useTab', './use-tab') + taking('getRouteApi', '@tanstack/react-router'),
  };
  const form = `import {
  type Tab,
  useTab as useThingTab,
} from '@/things/hooks/use-tab';`;
  assert.match(said('forms/thing-form.tsx', form, files), /^calls use-linked, which reads/);
});

test("so is one that takes a hook from the kernel's root, or from a platform kit's", () => {
  assert.match(row('useAuthState', '@oppenheimer/frontend-core', {}), /^calls a hook of @opp/);

  const files = {
    [`${KIT}/web/src/index.ts`]: "export * from './forms';\nexport * from './platform';\n",
    [`${KIT}/web/src/forms/index.ts`]: "export { ErrorAlert } from './components/error-alert';\n",
    [`${KIT}/web/src/platform/index.ts`]:
      "export { type Page, useSearchPage } from './hooks/use-search-page';\n",
    [`${KIT}/web/src/platform/hooks/use-search-page.ts`]: taking(
      'useSearch',
      '@tanstack/react-router',
    ),
    [`${KIT}/mobile/src/auth/index.ts`]: "export { useSignIn } from './hooks/use-sign-in';\n",
    [`${KIT}/mobile/src/auth/hooks/use-sign-in.ts`]: taking('useSignIn', '../../platform'),
    [`${KIT}/mobile/src/platform/index.ts`]: "export { useSignIn } from './hooks/use-sign-in';\n",
    [`${KIT}/mobile/src/platform/hooks/use-sign-in.ts`]: taking(
      'useLogin',
      '@oppenheimer/frontend-core/react',
    ),
  };
  const web = row('ErrorAlert, useSearchPage', '@oppenheimer/frontend-web', files);
  assert.match(web, /^calls use-search-page, which reads/);
  const mobile = row('useSignIn', '@oppenheimer/frontend-mobile/auth', files);
  assert.match(mobile, /^calls use-sign-in, which reads/);
});

test("a hook's type, an entity, and a hook with no read in it pass", () => {
  const files = {
    [`${THINGS}/hooks/use-things.ts`]: taking('useThings', '@oppenheimer/frontend-consumer/react'),
    [`${THINGS}/hooks/use-open.ts`]: taking('useState', 'react') + taking('useShut', './use-shut'),
    [`${THINGS}/hooks/use-shut.ts`]:
      taking('type NavTo', '@tanstack/react-router') + taking('useOpen', './use-open'),
    // What a lib file may import is the cruiser's (`module-lib-stays-pure`).
    [`${THINGS}/lib/start.ts`]: taking('THING_HOME', '@oppenheimer/frontend-consumer/react'),
    // The hooks that stand in for an effect come from the port too.
    [`${THINGS}/hooks/use-clock.ts`]: taking(
      'useLatest, useOncePer, useOnUnmount, useSubscription, useTimeout',
      '@oppenheimer/frontend-core/react',
    ),
    [`${KIT}/web/src/index.ts`]: "export * from './chat';\n",
    [`${KIT}/web/src/chat/index.ts`]:
      "export { useDraft } from './hooks/use-draft';\nexport { usePage } from './hooks/use-page';\n",
    [`${KIT}/web/src/chat/hooks/use-draft.ts`]: taking(
      'useErrorMessage as useWords, useUnsavedInput',
      '@oppenheimer/frontend-core/react',
    ),
    [`${KIT}/web/src/chat/hooks/use-page.ts`]: taking('useSearch', '@tanstack/react-router'),
  };
  for (const [name, from] of [
    ['type ThingNames', '../hooks/use-things'],
    ['ThingEntity', '@oppenheimer/frontend-core'],
    ['useOpen', '../hooks/use-open'],
    ['useClock', '../hooks/use-clock'],
    ['startThing', '../lib/start'],
    ['useDraft, type usePage', '@oppenheimer/frontend-web'],
  ]) {
    assert.equal(row(name, from, files), undefined, name);
  }
  const type = "import type { ThingNames } from '../hooks/use-things';";
  assert.equal(said('components/thing-row.tsx', type, files), undefined);
});
