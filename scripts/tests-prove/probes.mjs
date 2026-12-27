/** The calls that record which breaks and blocks a spec went through. */

const HIT = 'globalThis.testsProveHit?.';

/** What a probe adds before and after the text it watches. */
const PROBE = {
  expression: (id) => [`(${HIT}(${id}), `, ')'],
  statement: (id) => [`{ ${HIT}(${id}); `, ' }'],
  block: (id) => [` ${HIT}(${id});`, ''],
  shorthand: (id, name) => ['', `: (${HIT}(${id}), ${name})`],
  schema: (id) => ['', `.superRefine(() => { ${HIT}(${id}); })`],
};

/** `text` with every probe in place; it behaves as before and says what ran. */
export function instrument(text, probes) {
  const insertions = [];
  const outerFirst = [...probes].sort((a, b) => a.start - b.start || b.end - a.end || a.id - b.id);
  outerFirst.forEach(({ id, how, start, end }, depth) => {
    const [before, after] = PROBE[how](id, text.slice(start, end));
    insertions.push({ at: start, order: depth, text: before });
    insertions.push({ at: end, order: -1 - depth, text: after });
  });
  insertions.sort((a, b) => a.at - b.at || a.order - b.order);
  let out = '';
  let done = 0;
  for (const { at, text: added } of insertions) {
    out += text.slice(done, at) + added;
    done = at;
  }
  return out + text.slice(done);
}
