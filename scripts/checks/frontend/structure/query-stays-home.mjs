import { Rule } from '../../../lib/rule-check.mjs';
import { componentsOf, importedAs } from './app-components.mjs';
import { jsxUsages, withoutProps } from './jsx.mjs';

/** What a React Query result exposes. Reading any of these makes a value derived from it. */
const QUERY_FIELDS = ['data', 'isLoading', 'isFetching', 'isPending', 'isError', 'error', 'status'];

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
  const imports = source.matchAll(
    /import\s*{([^}]*)}\s*from\s*'@oppenheimer\/frontend-[a-z-]+\/react'/g,
  );
  return new Set([...imports].flatMap(([, names]) => importedAs(names)));
}

/**
 * The identifiers in `source` that hold a query result, or something read out of
 * one, each with whether it is the second. Two passes, so
 * `const rows = roles.data?.data ?? []` counts as derived.
 */
function queryBindingsOf(source, hooks) {
  const namesGiven = (value) => {
    const given = new RegExp(`\\b(?:const|let)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*${value}`, 'g');
    return [...source.matchAll(given)].map(([, name]) => name);
  };
  const bound = new Map();
  for (const hook of hooks) for (const name of namesGiven(`${hook}\\s*\\(`)) bound.set(name, false);
  for (let pass = 0; pass < 2; pass += 1) {
    for (const held of [...bound.keys()])
      for (const name of namesGiven(`${held}[.?]`)) bound.set(name, true);
  }
  return bound;
}

/** What each of `bindings` is read by, of the components below: by its name, with where it lives and whether it follows. */
function consumersOf(source, bindings, locals) {
  const consumers = new Map();
  for (const [component, origin] of locals) {
    for (const tag of jsxUsages(source, component)) {
      for (const binding of bindings) {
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
  return consumers;
}

/** Each query that `source` holds in one name for one child alone. */
function* heldWhole(source, locals, hooks) {
  const bindings = queryBindingsOf(source, hooks);
  for (const [held, readers] of consumersOf(source, [...bindings.keys()], locals)) {
    if (readers.size !== 1) continue;
    const [[component, { path, reads, follows }]] = readers;
    if (!reads || !follows) continue;
    const isUsed = bindings.get(held) ? valueUsedByParent : usedByParent;
    if (!isUsed(source, held, component)) yield { held, component, path };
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
function* heldInParts(source, locals, hooks) {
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
      if (!new RegExp(held).test(own)) yield { held: names.join(', '), component, path };
    }
  }
}

/**
 * A query belongs where its result is drawn: one may not be handed down to its
 * only consumer.
 *
 * Passing rows to the component that renders them is the intended flow, and so
 * is handing a mutation's pending flag to a `forms/` child, which may not
 * fetch. What this catches is a screen that subscribes to a query so exactly
 * one sibling below it can render the result: every settle of that query then
 * re-renders the rest of the page. Two siblings genuinely sharing one result
 * pass.
 *
 * What a component *costs* is not checked here: a line cap per kind pushes
 * people to shard files rather than name the jobs. The `*-render.spec.tsx`
 * files, with the React Compiler off, are the check for cost.
 *
 * The scan is deliberately narrow: it reads named imports from a product
 * package's React entrypoint and a single local JSX consumer, so a default
 * import, a hook re-exported by the kit or a `Map` that arrived as a prop all
 * pass it. It is a tripwire on the shape that actually recurred, not a proof.
 */
export class QueryStaysHome extends Rule {
  *breaches() {
    for (const { file, locals } of this.tree.apps.flatMap((app) => componentsOf(this.tree, app))) {
      const hooks = queryHooksOf(file.text);
      if (!file.name.endsWith('.tsx') || hooks.size === 0 || locals.size === 0) continue;
      // A comment and an i18n key say the names of a module too.
      const source = file.code.replace(/"[^"\n]*"|'[^'\n]*'/g, "''");
      const forOneChild = [
        ...heldInParts(source, locals, hooks),
        ...heldWhole(source, locals, hooks),
      ];
      for (const { held, component, path } of forOneChild) {
        yield {
          path: file.path,
          says: `subscribes to \`${held}\` only to hand it to <${component} /> (${path}), its one consumer. It may fetch — let it call the hook, so a settle of this query stops re-rendering everything beside it. See .agents/rules/frontend-architecture.md`,
        };
      }
    }
  }
}
