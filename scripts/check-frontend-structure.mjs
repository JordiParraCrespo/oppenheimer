#!/usr/bin/env node
/**
 * The frontend layout contract, checked. Everything here is a rule that broke
 * in a project built from this starter once it was left to prose:
 *
 *  - a module of the console and a feature of the phone app are named after a
 *    module of the kernel or of the app's product package (or are on the app's
 *    short allowlist), never after a screen
 *  - a module, directly under `apps/web/src`, holds units and what they share; a
 *    folder is entered through the file with its name, and hooks, helpers,
 *    dialogs and specs have a place each (`module-layout.mjs`)
 *  - a feature holds only the kind directories, and a kind directory holds
 *    files, never a sub-directory; so does a concern of a platform kit
 *  - a file is what its kind directory says: a hook's own name in `hooks/`, no
 *    markup in `lib/`; in an app also a spec in `__tests__/`, a dialog in `dialogs/`
 *  - in both apps, what is handed what it shows calls no hook that reads
 *    (`reading-hooks.mjs`)
 *  - nothing in the console calls one of React's effects (`react-effects.mjs`)
 *  - a route file composes; past 120 lines it contains
 *  - the console's ground and page frame are the shell's: no screen paints
 *    the ground, draws `EditorPage` or rebuilds the frame by hand
 *  - an app never re-creates a file the platform kit already ships
 *  - every workspace package carries a README.md and an AGENTS.md, every
 *    frontend app, `packages/frontend` and each platform kit an
 *    ARCHITECTURE.md, and every AGENTS.md points at a rule file
 *
 * Run: pnpm check:structure
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRUCTURE_DEBT } from './frontend-structure-debt.mjs';
import { listReadProblems } from './list-reads.mjs';
import { moduleComponents, moduleLayoutProblems, modulesOfApp } from './module-layout.mjs';
import { nestedTernaryLines } from './nested-ternaries.mjs';
import { queryStateSlotProblems } from './query-state-slots.mjs';
import { effectLines, effectsBanned } from './react-effects.mjs';
import { readsThroughHook } from './reading-hooks.mjs';
import { skeletonSlabProblems } from './skeleton-shape.mjs';
import { SLAB_DEBT } from './skeleton-slab-debt.mjs';

// `fileURLToPath`, not `.pathname`, for a checkout path with a space: see check-api-structure.mjs.
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const errors = [];
const fail = (message) => errors.push(message);

/** The rules that each file still owes, less those it was found to break in this run. */
const owed = new Map([...STRUCTURE_DEBT].map(([file, rules]) => [file, new Set(rules)]));

/** Fails a file that breaks a rule, unless the debt has it there for that rule. */
function failUnlessOwed(rule, file, message) {
  if (!owed.get(file)?.delete(rule)) fail(`${file}: ${message}`);
}

const KINDS = [
  'screens',
  'sections',
  'dialogs',
  'forms',
  'components',
  'hooks',
  'lib',
  '__tests__',
];
/** The kinds that are handed what they show. */
const PURE_KINDS = ['forms', 'components'];
const ROUTE_LINE_CAP = 120;
/**
 * What an app keeps beside its routes and modules: configuration, nothing
 * else. `console.ts` names the console's dialogs and lists, which the kit's
 * generic dialog slot and every module that opens one share. The console's
 * query client is a provider, so `query.ts` is the phone app's alone.
 */
const APP_CONFIG_FILES = {
  'apps/web': ['oppenheimer.ts', 'auth-client.ts', 'nav.ts', 'console.ts'],
  'apps/mobile': ['oppenheimer.ts', 'auth-client.ts', 'query.ts'],
};

const modulesOf = (pkg) => {
  const dir = join(root, 'packages/frontend', pkg, 'src/modules');
  // `core` is the kernel's own wiring (errors, storage), not something an app renders.
  return existsSync(dir)
    ? readdirSync(dir).filter((n) => n !== 'core' && statSync(join(dir, n)).isDirectory())
    : [];
};
const kernel = modulesOf('core');

/**
 * `folders` hold the app's own code, the ones its `arch` script reads. `keeps`
 * names what has code in a folder of the app: the folders that the rules on the
 * layers read by name, `__tests__` with the app's own specs, the files that start
 * it, and those that a tool reads or writes there.
 * `laterFailure` is how a component there says that a refetch failed over the
 * data it has drawn: `said` finds it, and `unsaid` words what one without it does.
 */
const APPS = [
  {
    app: 'apps/web',
    folders: ['src'],
    keeps: {
      '.': ['src', 'vite.config.ts', 'vitest.config.ts', 'vitest.setup.ts'],
      src: ['__tests__', 'app.tsx', 'lib', 'main.tsx', 'providers', 'routeTree.gen.ts', 'routes'],
    },
    routes: 'src/routes',
    // Its modules sit directly under src/, in the unit layout; the phone app keeps features/.
    src: 'src',
    product: 'consumer',
    // `public`: pages that render no entity.
    allow: ['public'],
    kit: 'web',
    laterFailure: {
      said: /<ErrorAlert\b/,
      unsaid: 'draws no ErrorAlert',
      example: 'apps/web/src/automations/tables/automations-table/automations-table.tsx',
    },
  },
  {
    app: 'apps/mobile',
    folders: ['app', 'features', 'lib'],
    keeps: {
      '.': [
        '__tests__',
        'app',
        'app.config.ts',
        'features',
        'index.ts',
        'lib',
        'vitest.config.ts',
        'vitest.setup.ts',
      ],
    },
    routes: 'app',
    features: 'features',
    product: 'consumer',
    allow: [],
    kit: 'mobile',
    // Its kit has no part for one: a section draws the read's `error` as red
    // text, or hands the whole read to the component that does.
    laterFailure: {
      said: /\.(?:error|isError)\b|\{[^{}]*\b(?:error|isError)\b[^{}]*\}\s*=\s*useSuspense|\bconst (\w+) = useSuspense[\s\S]*=\{\1\}/,
      unsaid: 'never asks for its `error`',
      example: 'apps/mobile/features/sessions/sections/sessions-list.tsx',
    },
  },
];
/** The platform kits, documented like the apps they serve, and the kind directories of a concern there. */
const KITS = [
  { kit: 'packages/frontend/web', kinds: ['dialogs', 'components', 'hooks', 'lib', '__tests__'] },
  {
    kit: 'packages/frontend/mobile',
    kinds: ['components', 'hooks', 'lib', '__tests__'],
    // The forms and the screens that a phone app mounts.
    also: { auth: ['forms', 'screens'] },
  },
];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

const SPEC = /\.(?:spec|test)\.tsx?$/;

/** The source files under a folder, less the specs; none where the folder is not there. */
const sources = (dir) =>
  existsSync(dir)
    ? [...walk(dir)].filter(
        (file) => /\.tsx?$/.test(file) && !SPEC.test(file) && !file.includes('/__tests__/'),
      )
    : [];

/** A file's source less its comments. */
const code = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const readCode = (file) => (existsSync(file) ? code(readFileSync(file, 'utf8')) : undefined);

const sourcesOf = ({ app, folders }) =>
  folders.flatMap((folder) => sources(join(root, app, folder)));

/** Fails a file that is handed what it shows and calls a hook that reads; `alias` is what its `@/` stands for. */
function failIfItReads(file, alias) {
  const packages = join(root, 'packages/frontend');
  const problem = readsThroughHook(file, { alias, packages, read: readCode });
  if (problem) fail(`${relative(root, file)}: ${problem}`);
}

const kitBasenames = (kit) => {
  const dir = join(root, 'packages/frontend', kit, 'src');
  const names = new Set();
  if (!existsSync(dir)) return names;
  for (const file of walk(dir)) {
    const base = file.split('/').pop();
    if (/\.(spec|test)\.tsx?$/.test(base) || base === 'index.ts' || base.endsWith('.d.ts'))
      continue;
    if (/\.tsx?$/.test(base)) names.add(base);
  }
  return names;
};

// One render-topology check: a query belongs where its result is drawn. The
// mistake it catches (subscribe on the page, thread the result down) is a
// placement mistake wearing a hook, and placement is what this script reads.
//
// What a component *costs* is not checked here: a line cap per kind pushes
// people to shard files rather than name the jobs. The `*-render.spec.tsx`
// files, with the React Compiler off, are the check for cost.
//
// The scan is deliberately narrow: it reads named imports from a product
// package's React entrypoint and a single local JSX consumer, so a default
// import, a hook re-exported by the kit or a `Map` that arrived as a prop all
// pass it. It is a tripwire on the shape that actually recurred, not a proof.

/** What a React Query result exposes. Reading any of these makes a value derived from it. */
const QUERY_FIELDS = ['data', 'isLoading', 'isFetching', 'isPending', 'isError', 'error', 'status'];

/**
 * The JSX opening tag for `<Name`, from the character after the name to the `>`
 * that closes it.
 *
 * Scanned rather than matched because a prop value holds arrows and generics —
 * `onCreated={(secret) => setSecret(secret)}` has two `>` in it, and a regex
 * stopping at the first one reads half a tag.
 */
function openingTag(source, from) {
  let depth = 0;
  for (let i = from; i < source.length; i += 1) {
    const char = source[i];
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === '>' && depth === 0) return source.slice(from, i);
    else if (char === '<' && depth === 0 && i > from) return source.slice(from, i);
  }
  return '';
}

/** Every `<Name` in `source`, with the text of its opening tag. */
function jsxUsages(source, name) {
  const tags = [];
  const pattern = new RegExp(`<${name}\\b`, 'g');
  let match = pattern.exec(source);
  while (match !== null) {
    tags.push(openingTag(source, match.index + match[0].length));
    match = pattern.exec(source);
  }
  return tags;
}

/** An opening tag without the `name={…}` props that `isCut` names. */
function withoutProps(tag, isCut) {
  let rest = tag;
  const start = /\b([\w-]+)={/g;
  for (let prop = start.exec(rest); prop; prop = start.exec(rest)) {
    let end = start.lastIndex;
    for (let depth = 1; depth > 0 && end < rest.length; end += 1) {
      if (rest[end] === '{') depth += 1;
      else if (rest[end] === '}') depth -= 1;
    }
    if (!isCut(prop[1], rest.slice(start.lastIndex, end - 1))) {
      start.lastIndex = end;
      continue;
    }
    rest = rest.slice(0, prop.index) + rest.slice(end);
    start.lastIndex = prop.index;
  }
  return rest;
}

/**
 * An `initial…={…}` prop. A child seeds its own state from one and never follows
 * it, so the parent has to hold the query until the value is there.
 */
const isSeed = (name) => /^initial[A-Z]/.test(name);

const withoutSeeds = (tag) => withoutProps(tag, isSeed);

/** Any of these names itself, not a key, an attribute or a field of something else. */
const saysAnyOf = (names) => `(?<![^.]\\.)\\b(?:${names.join('|')})\\b(?![:=])`;

/**
 * Whether a prop hands the child what `held` matches. The parent is the one that
 * reads it in a callback and in an element of its own, and that says by a `key`
 * when the child starts over.
 */
function handing(held) {
  const beforeAnArrowOrATag = new RegExp(`^(?:(?!=>|<)[\\s\\S])*${held}`);
  return (name, value) => name !== 'key' && beforeAnArrowOrATag.test(value);
}

/** A component's source with the props that `isCut` names taken out of each `<consumer>`. */
const ownOf = (source, consumer, isCut) =>
  jsxUsages(source, consumer).reduce(
    (own, tag) => own.replace(tag, () => withoutProps(tag, isCut)),
    source,
  );

/**
 * Whether the parent uses the query or the mutation `binding` for itself, beside
 * handing it to `<consumer>`: a control of its own waits on it, as a button's
 * `disabled={save.isPending}` does, it calls the mutation, or it uses the value.
 * Drawing how the read or the write went is not a use: the consumer that has the
 * hook draws that.
 */
function usedByParent(source, binding, consumer) {
  const own = ownOf(source, consumer, () => true);
  const drawn = `(?:${QUERY_FIELDS.join('|')}|is[A-Z]\\w*|refetch)\\b`;
  return (
    new RegExp(`\\bdisabled={[^{}]*\\b${binding}\\b[^{}]*}`).test(own) ||
    new RegExp(`\\b${binding}\\??\\.(?!${drawn})`).test(own) ||
    valueUsedByParent(source, `${binding}\\??\\.data`, consumer)
  );
}

/** What a declaration names: `rows`, `{ items: rows = [], total }`, `[first, ...rest]`. */
const DECLARED = String.raw`\b(?:const|let)\s+(\w+|{[^{}]*}|\[[^[\]]*\])(?:\s*:[^=;]+)?\s*=`;

const namesIn = (declared) =>
  declared
    .replace(/[{}[\]]/g, '')
    .split(',')
    .flatMap((part) => part.match(/\w+(?=\s*(?:=|$))/) ?? []);

/** Whether the parent says `name` anywhere but where it declares it and where it hands it to `<consumer>`. */
function saidByParent(source, name, consumer) {
  const held = saysAnyOf([name]);
  const own = ownOf(source, consumer, handing(held)).replace(new RegExp(DECLARED, 'g'), '');
  return new RegExp(held).test(own);
}

/**
 * The same for a value that the parent read out of a query. What it makes of the
 * value first, as in `const rows = byName(hosts.data)`, is a use where the parent
 * uses that, and so on for what it makes of the rows; a callback or an element made
 * of it is the parent's own. A wait on the value is a use too, because no script can
 * tell it from the answer to a record that is not there.
 */
function valueUsedByParent(source, value, consumer, followed = []) {
  const beforeAnArrowOrATag = `(?:(?!=>|(?<!\\w)<[\\w>])[^;])*?${saysAnyOf([value])}[^;]*;`;
  const made = new RegExp(`${DECLARED}${beforeAnArrowOrATag}`, 'g');
  const names = [...source.matchAll(made)]
    .flatMap(([, declared]) => namesIn(declared))
    .filter((name) => !followed.includes(name));
  return (
    saidByParent(source.replace(made, ''), value, consumer) ||
    names.some((name) => valueUsedByParent(source, name, consumer, [...followed, ...names]))
  );
}

/** The names a file imports from a product package's React entrypoint — its query and mutation hooks. */
function queryHooksOf(source) {
  const names = new Set();
  const pattern = /import\s*{([^}]*)}\s*from\s*'@oppenheimer\/frontend-[a-z-]+\/react'/g;
  let match = pattern.exec(source);
  while (match !== null) {
    for (const part of match[1].split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name) names.add(name);
    }
    match = pattern.exec(source);
  }
  return names;
}

/**
 * The components a file imports from elsewhere in its own feature tree, each
 * with the kind directory it came from and whether that kind may fetch.
 *
 * The kind is what decides whether handing it a query result is a mistake:
 * `forms/` and `components/` are forbidden to fetch, so the section above them
 * *must* pass the pending flag and the error down. A `sections/`, `dialogs/` or
 * `screens/` sibling has no such excuse. One from the same directory, `./x`,
 * goes by.
 */
function featureComponentsOf(source) {
  const byName = new Map();
  const pattern =
    /import\s*(?:type\s*)?{([^}]*)}\s*from\s*'(?:[^']*features\/[^'/]+|\.\.)\/([a-z_]+)\/[^']*'/g;
  let match = pattern.exec(source);
  while (match !== null) {
    for (const part of match[1].split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name && /^[A-Z]/.test(name)) {
        byName.set(name, { path: `${match[2]}/`, reads: FETCHING_KINDS.has(match[2]) });
      }
    }
    match = pattern.exec(source);
  }
  return byName;
}

/**
 * The identifiers in `source` that hold a query result, or something read out of
 * one, each with whether it is the second. Two passes, so
 * `const rows = roles.data?.data ?? []` counts as derived.
 */
function queryBindingsOf(source, hooks) {
  const bound = new Map();
  for (const hook of hooks) {
    const pattern = new RegExp(
      `\\b(?:const|let)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*${hook}\\s*\\(`,
      'g',
    );
    let match = pattern.exec(source);
    while (match !== null) {
      bound.set(match[1], false);
      match = pattern.exec(source);
    }
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (const name of [...bound.keys()]) {
      const pattern = new RegExp(
        `\\b(?:const|let)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*${name}[.?]`,
        'g',
      );
      let match = pattern.exec(source);
      while (match !== null) {
        bound.set(match[1], true);
        match = pattern.exec(source);
      }
    }
  }
  return bound;
}

const FETCHING_KINDS = new Set(['screens', 'sections', 'dialogs']);

/**
 * A query result may not be handed down to its only consumer.
 *
 * Passing rows to the component that renders them is the intended flow, and so
 * is handing a mutation's pending flag to a `forms/` child, which may not
 * fetch. What this catches is a screen that subscribes to a query so exactly
 * one sibling below it can render the result: every settle of that query then
 * re-renders the rest of the page. Two siblings genuinely sharing one result
 * pass.
 */
function checkQueryStaysHome(raw, label, locals) {
  const hooks = queryHooksOf(raw);
  if (hooks.size === 0) return;
  if (locals.size === 0) return;
  // A comment and an i18n key say the names of a module too.
  const source = code(raw).replace(/"[^"\n]*"|'[^'\n]*'/g, "''");
  checkPartsStayHome(source, label, locals, hooks);
  const bindings = queryBindingsOf(source, hooks);
  if (bindings.size === 0) return;

  /** binding -> the components below that read it, by name, with where each lives. */
  const consumers = new Map();
  for (const [component, origin] of locals) {
    for (const tag of jsxUsages(source, component)) {
      for (const binding of bindings.keys()) {
        const readIn = (text) =>
          new RegExp(`\\b${binding}\\s*[.?]\\s*(?:${QUERY_FIELDS.join('|')})\\b`).test(text) ||
          new RegExp(`=\\s*{\\s*${binding}\\s*}`).test(text);
        if (!readIn(tag)) continue;
        if (!consumers.has(binding)) consumers.set(binding, new Map());
        // One that only seeds itself still shares the query with another.
        const readers = consumers.get(binding);
        const follows = readers.get(component)?.follows || readIn(withoutSeeds(tag));
        readers.set(component, { ...origin, follows });
      }
    }
  }

  for (const [binding, readers] of consumers) {
    if (readers.size !== 1) continue;
    const [component, { path, reads, follows }] = [...readers][0];
    if (!reads || !follows) continue;
    const isUsed = bindings.get(binding) ? valueUsedByParent : usedByParent;
    if (isUsed(source, binding, component)) continue;
    failForOneChild(label, binding, component, path);
  }
}

/**
 * The same for a query that is taken apart where it is called, as in
 * `const { data: hosts = [], error } = useHosts()`. The names of one call are
 * one query, and a parent that says any of them beside handing it to the one
 * child uses it. Here that goes for a skeleton while `isPending` too: the part
 * behind it may be one that a list draws as well. A pattern inside the pattern
 * goes by.
 */
function checkPartsStayHome(source, label, locals, hooks) {
  const calls = new RegExp(
    `\\bconst\\s*{([^{}]*)}\\s*=\\s*(?:${[...hooks].join('|')})\\s*\\(`,
    'g',
  );
  for (const [call, pattern] of source.matchAll(calls)) {
    const names = namesIn(pattern);
    const held = saysAnyOf(names);
    const isHanded = handing(held);
    const isFollowed = (name, value) => !isSeed(name) && isHanded(name, value);
    // A mutation that a callback starts for the child is the child's.
    const isCalled = new RegExp(`${held}\\(`);
    for (const [component, { path, reads }] of locals) {
      const tags = jsxUsages(source, component);
      if (!reads || tags.every((tag) => withoutProps(tag, isFollowed) === tag)) continue;
      const isChilds = (name, value) => isHanded(name, value) || isCalled.test(value);
      const own = ownOf(source.replace(call, ''), component, isChilds);
      if (!new RegExp(held).test(own)) failForOneChild(label, names.join(', '), component, path);
    }
  }
}

function failForOneChild(label, held, component, path) {
  fail(
    `${label}: subscribes to \`${held}\` only to hand it to <${component} /> (${path}), its one consumer. It may fetch — let it call the hook, so a settle of this query stops re-rendering everything beside it. See .agents/rules/frontend-architecture.md`,
  );
}

/** The root of a dialog: the web design system's, the web kit's and React Native's. */
const DIALOG = /<(?:Dialog|ConfirmDialog|Modal)\b/;

/** The kinds whose files do not repeat it in their name; a form is still called one. */
const KIND_SUFFIX = /^(?:screen|section|dialog|component|hook)$/;

/**
 * What a file of a feature is not, by the kind directory it is in: the table
 * "The anatomy of a feature" of the phone app's ARCHITECTURE.md, row by row. A
 * kit's concern has the same kinds and is held to the rows marked `inKits`; what
 * a module of the console holds is `module-layout.mjs`.
 */
const MISPLACED = [
  {
    rule: 'no-barrel',
    is: ({ name }) => /^index\.tsx?$/.test(name),
    message: 'no barrels inside a feature; a route imports the screen by its path',
  },
  {
    rule: 'plain-kebab-names',
    is: ({ kind, name }) => {
      const singular = kind.replace(/s$/, '');
      const repeats = KIND_SUFFIX.test(singular) && name.endsWith(`-${singular}.tsx`);
      return /\.tsx?$/.test(name) && (/[A-Z_]/.test(name) || repeats);
    },
    message:
      'a file name is kebab-case and does not repeat its kind, which the directory says (dialogs/add-host.tsx, not AddHost.tsx or add-host-dialog.tsx)',
  },
  {
    rule: 'specs-in-tests',
    is: ({ kind, name }) => kind !== '__tests__' && SPEC.test(name),
    message:
      "a feature's specs are in its __tests__/ (apps/mobile/features/sessions/__tests__/session-filters.spec.ts)",
  },
  {
    rule: 'hooks-are-use',
    inKits: true,
    is: ({ kind, name }) => kind === 'hooks' && !SPEC.test(name) && !/^use-.*\.tsx?$/.test(name),
    message:
      'a file in hooks/ is named after its hook, use-*.ts (apps/mobile/features/sessions/hooks/use-chat-state.ts); what calls no hook goes in lib/',
  },
  {
    rule: 'lib-has-no-markup',
    inKits: true,
    is: ({ kind, name }) => kind === 'lib' && !SPEC.test(name) && name.endsWith('.tsx'),
    message:
      'lib/ holds types, mappers and constants in .ts files (apps/mobile/features/sessions/lib/session-filters.ts); markup is a component, in components/',
  },
  {
    // A placeholder draws the container of what it stands for, a dialog's too.
    rule: 'dialogs-in-dialogs',
    is: ({ kind, name, source }) =>
      kind === 'components' && !name.endsWith('-skeleton.tsx') && DIALOG.test(code(source)),
    message:
      'a dialog is a file of dialogs/, one each, and owns its mutation (apps/web/src/hosts/dialogs/add-host.tsx); components/ holds what is drawn inside it',
  },
];

/** What an install or a build leaves in an app: no code of ours. */
const LEFT_BY_A_TOOL = /^\.|^(node_modules|android|ios|dist|coverage)$/;

/** Declarations, such as `vite-env.d.ts`, are no code of ours either. */
const isOwnCode = (file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts');

for (const { app, keeps, routes, features, src, product, allow, kit } of APPS) {
  const appDir = join(root, app);
  if (!existsSync(appDir)) continue;
  const allowed = new Set([...kernel, ...modulesOf(product), ...allow]);
  const home = `${features ?? src}/<module>`;

  // features: names, kinds, flatness
  const featuresDir = features && join(appDir, features);
  if (featuresDir && existsSync(featuresDir)) {
    for (const name of readdirSync(featuresDir)) {
      const featureDir = join(featuresDir, name);
      if (!statSync(featureDir).isDirectory()) {
        fail(
          `${app}/${features}/${name}: a feature is a directory named after a module; loose files do not belong here`,
        );
        continue;
      }
      if (!allowed.has(name)) {
        fail(
          `${app}/${features}/${name}: not a module of @oppenheimer/frontend-core or @oppenheimer/frontend-${product}, and not on the app's allowlist (${[...allow].join(', ') || 'none'})`,
        );
      }
      for (const kind of readdirSync(featureDir)) {
        const kindDir = join(featureDir, kind);
        if (!statSync(kindDir).isDirectory()) {
          fail(
            `${app}/${features}/${name}/${kind}: a feature holds kind directories (${KINDS.join(', ')}), not files`,
          );
          continue;
        }
        if (!KINDS.includes(kind)) {
          fail(`${app}/${features}/${name}/${kind}: not a kind directory (${KINDS.join(', ')})`);
          continue;
        }
        for (const entry of readdirSync(kindDir, { withFileTypes: true })) {
          const label = `${app}/${features}/${name}/${kind}/${entry.name}`;
          if (entry.isDirectory()) {
            if (kind !== '__tests__') {
              fail(
                `${label}: a kind directory holds files, never a sub-directory — a feature that wants one is two features`,
              );
            }
            continue;
          }
          const source = readFileSync(join(kindDir, entry.name), 'utf8');
          if (/\.tsx$/.test(entry.name) && !SPEC.test(entry.name)) {
            checkQueryStaysHome(source, label, featureComponentsOf(source));
          }
          if (PURE_KINDS.includes(kind) && /\.tsx?$/.test(entry.name) && !SPEC.test(entry.name)) {
            failIfItReads(join(kindDir, entry.name), appDir);
          }
          const file = { kind, name: entry.name, source };
          for (const { rule, message } of MISPLACED.filter(({ is }) => is(file))) {
            failUnlessOwed(rule, label, message);
          }
        }
      }
    }
  }

  // modules: the unit layout
  const moduleDirs = src ? modulesOfApp(appDir).names.map((name) => join(appDir, src, name)) : [];
  if (src) {
    for (const problem of moduleLayoutProblems(appDir, { app, allowed })) fail(problem);
    for (const { file, source, locals, takesProps } of moduleComponents(appDir)) {
      checkQueryStaysHome(source, relative(root, file), locals);
      if (takesProps) failIfItReads(file, join(appDir, src));
    }
  }

  // routes: the line cap
  const routesDir = join(appDir, routes);
  if (existsSync(routesDir)) {
    for (const file of walk(routesDir)) {
      if (!/\.tsx?$/.test(file) || file.endsWith('.gen.ts')) continue;
      const lines = readFileSync(file, 'utf8').split('\n').length;
      if (lines > ROUTE_LINE_CAP) {
        fail(
          `${relative(root, file)}: ${lines} lines; a route file composes (cap ${ROUTE_LINE_CAP}). Move the body into ${home}/screens/`,
        );
      }
    }
  }

  // the app's lib/ is configuration: the DI container, the auth client, the
  // nav, the query client. A helper there is a helper the kit should ship.
  const libDir = join(appDir, routes === 'app' ? 'lib' : 'src/lib');
  if (existsSync(libDir)) {
    for (const file of walk(libDir)) {
      const base = file.split('/').pop();
      if (!APP_CONFIG_FILES[app].includes(base)) {
        fail(
          `${relative(root, file)}: this app's lib/ holds only ${APP_CONFIG_FILES[app].join(', ')}. A helper two modules use belongs in the platform kit; one module's belongs in a lib/ of ${home}/`,
        );
      }
    }
  }

  // no second copy of something the kit ships
  const shipped = kitBasenames(kit);
  const ownDirs = [
    ...(featuresDir ? [featuresDir] : moduleDirs),
    join(appDir, 'src/components'),
    join(appDir, 'components'),
  ];
  for (const dir of ownDirs) {
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const base = file.split('/').pop();
      if (shipped.has(base)) {
        fail(
          `${relative(root, file)}: @oppenheimer/frontend-${kit} already ships ${base}; import it from the kit instead of keeping a copy`,
        );
      }
    }
  }

  // An app owns its routes, its modules and what starts them. No rule on the layers reads the rest.
  for (const [folder, kept] of Object.entries(keeps)) {
    const dir = join(appDir, folder);
    for (const entry of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
      const path = join(dir, entry.name);
      const known = kept.includes(entry.name) || moduleDirs.includes(path);
      if (known || LEFT_BY_A_TOOL.test(entry.name)) continue;
      const files = entry.isDirectory() ? [...walk(path)] : [path];
      if (files.some(isOwnCode)) {
        fail(
          `${relative(root, path)}: the code of ${relative(root, dir)} is in ${home}/ and in ${kept.join(', ')}, and nowhere else. What two modules use is in the platform kit. For the settings of a new tool, add the name of their file to \`keeps\` in scripts/check-frontend-structure.mjs`,
        );
      }
    }
  }
}

// A kit's concern is laid out like a feature: kind directories of files, and
// the `index.ts` that other concerns meet it at. A folder of declarations alone
// (`types/`, which types another library) is no concern.
for (const { kit, kinds: shared, also } of KITS) {
  const src = join(root, kit, 'src');
  if (!existsSync(src)) continue;
  for (const concern of readdirSync(src)) {
    const concernDir = join(src, concern);
    const label = `${kit}/src/${concern}`;
    if (!statSync(concernDir).isDirectory()) {
      // The specs of several concerns share a `*.spec-support.ts`, so none of them can hold it.
      if (concern !== 'index.ts' && !concern.endsWith('.spec-support.ts'))
        fail(`${label}: a file in no concern, so no rule on the layers reads it; move it into one`);
      continue;
    }
    const kinds = [...shared, ...(also?.[concern] ?? [])];
    if ([...walk(concernDir)].every((file) => file.endsWith('.d.ts'))) continue;
    if (!existsSync(join(concernDir, 'index.ts'))) {
      fail(
        `${label}: a concern has an index.ts that names what is public, the only file another concern imports (${kit}/src/forms/index.ts)`,
      );
    }
    for (const kind of readdirSync(concernDir, { withFileTypes: true })) {
      if (!kind.isDirectory()) {
        if (kind.name !== 'index.ts')
          fail(`${label}/${kind.name}: a file in no kind directory (${kinds.join(', ')})`);
        continue;
      }
      if (!kinds.includes(kind.name)) {
        fail(
          `${label}/${kind.name}: not a kind directory of this concern (${kinds.join(', ')}); a second subject is a concern of its own, beside ${concern}/`,
        );
        continue;
      }
      for (const entry of readdirSync(join(concernDir, kind.name), { withFileTypes: true })) {
        const file = `${label}/${kind.name}/${entry.name}`;
        if (entry.isDirectory()) {
          if (kind.name !== '__tests__') {
            fail(
              `${file}: a kind directory holds files, never a sub-directory — a concern that wants one is two concerns`,
            );
          }
          continue;
        }
        const misplaced = MISPLACED.filter(
          ({ inKits, is }) => inKits && is({ kind: kind.name, name: entry.name }),
        );
        for (const { message } of misplaced) fail(`${file}: ${message}`);
      }
    }
  }
}

// One component per file, in an app. Biome's `noNestedComponentDefinitions`
// only sees a component declared inside another; two declared side by side
// pass it, and the second one is always the one nobody finds. The pattern is a
// tripwire on the usual top-level shapes, not a parser. The kit is exempt: a
// primitives file there exports a family meant to be read together
// (`AuthLink`, `AuthBackLink`, …).
const TOP_LEVEL_COMPONENT =
  /^(?:export\s+)?(?:default\s+)?(?:function\s+([A-Z]\w*)|class\s+([A-Z]\w*)\s+extends\s+(?:React\.)?(?:Pure)?Component\b|(function)\s*\(|const\s+([A-Z]\w*)\s*(?::(?:[^=]|=>)+)?=\s*(?:(?:<[^=]*>\s*)?\((?:[^()]|\([^()]*\))*\)\s*(?::[^=]*)?=>|\w+\s*=>|function\b|(?:React\.)?(?:memo|forwardRef)\s*[<(]))/gm;
for (const file of APPS.flatMap(sourcesOf).filter((name) => name.endsWith('.tsx'))) {
  const names = [...readFileSync(file, 'utf8').matchAll(TOP_LEVEL_COMPONENT)].map((match) =>
    match.slice(1).find(Boolean),
  );
  if (names.length > 1) {
    failUnlessOwed(
      'one-component-per-file',
      relative(root, file),
      `${names.length} components (${names.join(', ')}) — one component per file; give each its own file`,
    );
  }
}

// The page frame is the shell's. A route declares its measure (`pane` in the
// kit's `shell/lib/pane.ts`) and the shell paints the ground and draws the
// frame (the scroll, the measure, the gutter) once. Two shapes put a frame
// back in a screen, and each is how pages drifted onto two greys at five
// widths: painting the ground or wrapping itself in `EditorPage`, and
// rebuilding the frame by hand, an element that scrolls around a centred
// `max-w-*` column. `public` is exempt: its pages render outside any shell,
// so they own their ground. Classes are read from each element's
// `className`, every string in it (a `cn(...)` included), with comments
// stripped first; a tripwire, not a parser.
//
// The console alone is read: the phone has no such shell, and what it draws
// before its tabs are there (the gate, the root layout) paints its own ground.
const GROUND = /\bbg-(?:canvas|background)\b|<EditorPage(?:Body)?\b/;
const SCROLLS = /\boverflow-(?:y-)?auto\b/;
const GROUND_OWNERS = ['public'];

/** Every string literal in a tag's `className` value, as one class list. */
function classesOf(tag) {
  const at = tag.search(/\bclassName\s*=/);
  if (at === -1) return '';
  let i = tag.indexOf('=', at) + 1;
  while (/\s/.test(tag[i])) i += 1;
  let value;
  if (tag[i] === '"' || tag[i] === "'") value = tag.slice(i, tag.indexOf(tag[i], i + 1) + 1);
  else {
    let depth = 0;
    let j = i;
    for (; j < tag.length; j += 1) {
      if (tag[j] === '{') depth += 1;
      else if (tag[j] === '}' && --depth === 0) break;
    }
    value = tag.slice(i, j + 1);
  }
  return [...value.matchAll(/(["'`])((?:(?!\1).)*)\1/g)].map((m) => m[2]).join(' ');
}

const centred = (classes) => /\bmx?-auto\b/.test(classes) && /\bmax-w-/.test(classes);

/** The text inside the element whose opening tag ends at `from`, up to its closing tag. */
function childrenOf(source, name, from) {
  const tags = new RegExp(`<(/?)${name.replace('.', '\\.')}\\b`, 'g');
  tags.lastIndex = from;
  let depth = 1;
  let match = tags.exec(source);
  while (match !== null) {
    if (match[1]) {
      if (--depth === 0) return source.slice(from, match.index);
    } else if (
      !openingTag(source, match.index + match[0].length)
        .trimEnd()
        .endsWith('/')
    ) {
      depth += 1;
    }
    match = tags.exec(source);
  }
  return source.slice(from);
}

/** An element that scrolls with a centred `max-w-*` column inside it, if the file has one. */
function rebuiltFrame(source) {
  for (const open of source.matchAll(/<([A-Za-z][\w.]*)\b/g)) {
    const tag = openingTag(source, open.index + open[0].length);
    if (!SCROLLS.test(classesOf(tag)) || tag.trimEnd().endsWith('/')) continue;
    const inside = childrenOf(source, open[1], open.index + open[0].length + tag.length + 1);
    for (const child of inside.matchAll(/<([A-Za-z][\w.]*)\b/g)) {
      if (centred(classesOf(openingTag(inside, child.index + child[0].length)))) return true;
    }
  }
  return false;
}

for (const file of sources(join(root, 'apps/web/src'))) {
  const name = relative(root, file);
  if (!name.endsWith('.tsx')) continue;
  if (GROUND_OWNERS.some((owner) => name.startsWith(`apps/web/src/${owner}/`))) continue;
  const source = code(readFileSync(file, 'utf8'));
  const ground = source.match(GROUND);
  if (ground) {
    fail(
      `${name}: \`${ground[0]}\` — the console's ground and page frame are the shell's. Declare the page's measure as the route's \`staticData.pane\` and render only the content. See .agents/rules/frontend-architecture.md`,
    );
  }
  if (rebuiltFrame(source)) {
    fail(
      `${name}: an element that scrolls around a centred \`max-w-*\` column is the page frame rebuilt. Declare the measure as the route's \`staticData.pane\` and render only the content. See .agents/rules/frontend-architecture.md`,
    );
  }
}

// Every query a frontend package's React layer declares shares entities across
// refetches (why: `packages/frontend/core/src/react/query.ts`). The core's
// `useQuery` and `useQueries` apply it, so the fence is on the import.
const QUERY_HOOK_IMPORT = /import\s*\{([^}]*)\}\s*from\s*'@tanstack\/react-query'/g;
const FENCED_HOOKS = ['useQuery', 'useQueries', 'useSuspenseQuery', 'useSuspenseQueries'];
for (const pkg of readdirSync(join(root, 'packages/frontend'))) {
  const dir = join(root, 'packages/frontend', pkg, 'src/react');
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    // `query.ts` is the wrapper itself.
    if (!/\.tsx?$/.test(name) || /\.(spec|test)\.tsx?$/.test(name) || name === 'query.ts') continue;
    const source = readFileSync(join(dir, name), 'utf8');
    for (const match of source.matchAll(QUERY_HOOK_IMPORT)) {
      const names = match[1].split(',').map((part) => part.trim().replace(/^type\s+/, ''));
      for (const hook of FENCED_HOOKS.filter((fenced) => names.includes(fenced))) {
        fail(
          `packages/frontend/${pkg}/src/react/${name}: imports ${hook} from @tanstack/react-query — use the one from @oppenheimer/frontend-core/react, which shares entities across refetches`,
        );
      }
    }
  }
}

// How an app polls is one policy, `LIVE_POLL` in the product package's
// `live-poll.ts`, the only file that names TanStack's polling options. A
// `refetchInterval` anywhere else is a second policy nobody finds.
const polling = [
  ...APPS.flatMap(sourcesOf),
  ...readdirSync(join(root, 'packages/frontend')).flatMap((pkg) =>
    sources(join(root, 'packages/frontend', pkg, 'src/react')).filter(
      (file) => !file.endsWith('/live-poll.ts'),
    ),
  ),
];
for (const file of polling) {
  if (/\brefetchInterval\b/.test(readFileSync(file, 'utf8'))) {
    fail(
      `${relative(root, file)}: sets refetchInterval — polling is LIVE_POLL's (packages/frontend/consumer/src/react/live-poll.ts): a package hook spreads usePollWhile(), and an app asks the package for the hook that polls`,
    );
  }
}

// A Suspense read throws only its first failure, to the boundary above it; a
// refetch that fails over data already drawn is `error` on the read, and
// nothing shows it unless the component that reads does. So an app file that
// reads through a product package's `useSuspense…` hook says it too, in the
// app's own way (`laterFailure`). A tripwire on the file, not a proof that what
// is drawn is that `error`.
const SUSPENSE_READ = /\buseSuspense[A-Z]\w*\(/;
// A component where a refetch that fails changes nothing on screen (a form
// seeded once, a filter row) says why on a comment of its own, instead of
// drawing an alert the reader cannot act on. Read from the raw source: `code`
// drops comments.
const NOT_DRAWN = /\/\/ A refetch that fails is not drawn here: \S/;
for (const app of APPS) {
  const { said, unsaid, example } = app.laterFailure;
  for (const file of sourcesOf(app)) {
    const raw = readFileSync(file, 'utf8');
    const source = code(raw);
    if (SUSPENSE_READ.test(source) && !said.test(source) && !NOT_DRAWN.test(raw)) {
      failUnlessOwed(
        'later-failure-is-said',
        relative(root, file),
        `reads through ${SUSPENSE_READ.exec(source)[0].slice(0, -1)} and ${unsaid} — a refetch that fails over drawn data does not throw; show the read's \`error\` beside the data, as ${example} does, or say why it is not drawn (\`// A refetch that fails is not drawn here: …\`)`,
      );
    }
  }
}

/** The source files of the apps and of the frontend packages. */
const frontendFiles = [
  ...APPS.flatMap(sourcesOf),
  ...readdirSync(join(root, 'packages/frontend')).flatMap((pkg) =>
    sources(join(root, 'packages/frontend', pkg, 'src')),
  ),
];

// A read's states are `QueryState`'s slots, and a slot left out draws
// nothing; `query-state-slots.mjs` holds each use to the slots it needs.
// The kit's own spec composes the slots conditionally, so specs are not read.
for (const file of frontendFiles) {
  for (const { line, message } of queryStateSlotProblems(readFileSync(file, 'utf8'))) {
    fail(`${relative(root, file)}:${line}: ${message}`);
  }
}

// A placeholder has the shape of what replaces it; `skeleton-shape.mjs`
// fails a `Skeleton` that is a slab. `skeleton-slab-debt.mjs`
// holds the files that held slabs when the check landed, each to its count.
// The design system's records own their placeholders, so its components are read too.
const skeletonFiles = [
  ...frontendFiles,
  ...sources(join(root, 'packages/frontend/design-system/web/src')),
];
for (const file of skeletonFiles) {
  const name = relative(root, file);
  const slabs = skeletonSlabProblems(readFileSync(file, 'utf8'));
  const allowed = SLAB_DEBT.get(name) ?? 0;
  if (slabs.length < allowed) {
    fail(
      `${name}: holds ${slabs.length} slab${slabs.length === 1 ? '' : 's'}, SLAB_DEBT says ${allowed} — lower its count in scripts/skeleton-slab-debt.mjs (remove it at zero)`,
    );
    continue;
  }
  if (slabs.length === allowed) continue;
  for (const { line, message } of slabs) fail(`${name}:${line}: ${message}`);
}

// The design systems are frontend packages too, one folder deeper than the others.
const designSystemFiles = ['web', 'mobile'].flatMap((kit) =>
  sources(join(root, 'packages/frontend/design-system', kit, 'src')),
);
for (const file of [...frontendFiles, ...designSystemFiles]) {
  const name = relative(root, file);
  const lines = nestedTernaryLines(readFileSync(file, 'utf8'), name);
  if (lines.length > 0) {
    fail(
      `${name}: a ternary inside another (line ${lines.join(', ')}) — return each case early from a named function, or read it off a record keyed by the state`,
    );
  }
}

// Nothing in the console calls one of React's effects, nor do the packages it
// is made of; `react-effects.mjs` says which files that is, and which few
// shared hooks may.
for (const file of frontendFiles) {
  const name = relative(root, file);
  const lines = effectsBanned(name) ? effectLines(readFileSync(file, 'utf8'), name) : [];
  if (lines.length > 0) {
    fail(
      `${name}: a call to one of React's effects (line ${lines.join(', ')}) — derive it in render, do it in the event handler, or call a shared hook ("No effects" in .agents/rules/frontend-architecture.md)`,
    );
  }
}

// A list the workspace grows is paged by the API: `list-reads.mjs` fails a
// fixed `limit` and a pager drawn in the browser, in every client of the API.
const LIST_READERS = [
  'packages/frontend/core/src',
  'packages/frontend/consumer/src',
  'packages/frontend/web/src',
  'packages/frontend/mobile/src',
  ...APPS.flatMap(({ app, folders }) => folders.map((folder) => `${app}/${folder}`)),
  'apps/extension/src',
  'apps/cli/src',
  'apps/mcp/src',
];
for (const base of LIST_READERS) {
  if (!existsSync(join(root, base))) continue;
  for (const file of walk(join(root, base))) {
    if (!/\.tsx?$/.test(file) || /(\/__tests__\/|\.spec\.|\.test\.|\.gen\.)/.test(file)) continue;
    for (const { line, message } of listReadProblems(readFileSync(file, 'utf8'))) {
      fail(`${relative(root, file)}:${line}: ${message}`);
    }
  }
}

// docs: every workspace package documented, frontend surfaces with an ARCHITECTURE.md
const workspacePackages = [];
const PACKAGE_ROOTS = [
  'apps',
  'packages',
  'packages/backend',
  'packages/frontend/design-system',
  'packages/frontend',
  'packages/go',
];
for (const base of PACKAGE_ROOTS) {
  const dir = join(root, base);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    const pkgDir = join(dir, name);
    if (statSync(pkgDir).isDirectory() && existsSync(join(pkgDir, 'package.json')))
      workspacePackages.push(relative(root, pkgDir));
  }
}
for (const pkg of workspacePackages) {
  for (const doc of ['README.md', 'AGENTS.md']) {
    if (!existsSync(join(root, pkg, doc)))
      fail(`${pkg}: missing ${doc} — every workspace package carries one`);
  }
  const agents = join(root, pkg, 'AGENTS.md');
  if (existsSync(agents) && !/\.agents\/rules\/[a-z-]+\.md/.test(readFileSync(agents, 'utf8'))) {
    fail(
      `${pkg}/AGENTS.md: links no rule file under .agents/rules/ — an AGENTS.md is a map to the rules, not a copy of them`,
    );
  }
}
const surfaces = [
  ...APPS.map(({ app }) => app),
  'packages/frontend',
  ...KITS.map(({ kit }) => kit),
];
for (const surface of surfaces) {
  if (existsSync(join(root, surface)) && !existsSync(join(root, surface, 'ARCHITECTURE.md'))) {
    fail(`${surface}: missing ARCHITECTURE.md — the layer model and the cookbook live there`);
  }
}

for (const [file, rules] of owed) {
  for (const rule of rules) {
    fail(
      `${file}: no longer breaks \`${rule}\`; take it out of its line in scripts/frontend-structure-debt.mjs`,
    );
  }
}

if (errors.length > 0) {
  console.error(`Frontend structure: ${errors.length} problem${errors.length === 1 ? '' : 's'}\n`);
  for (const error of errors) console.error(`  ✖ ${error}`);
  console.error('\nSee .agents/rules/frontend-architecture.md');
  process.exit(1);
}
console.log(
  `Frontend structure: ${APPS.length} apps and ${workspacePackages.length} packages conform.`,
);
