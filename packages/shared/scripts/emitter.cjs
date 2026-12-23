/**
 * What the `emit-*.cjs` generators share: where the runner's generated files
 * live, the Go they write by hand-kept gofmt rules, and the run itself (write,
 * or `--check` against what is committed). Each generator keeps what is its
 * own: the schema it reads and the file it renders.
 */
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, relative } = require('node:path');

/** A file under `apps/runner/internal`. */
const runnerPath = (...segments) =>
  join(__dirname, '..', '..', '..', 'apps', 'runner', 'internal', ...segments);

/** gofmt aligns a const group's `=` to its widest name. */
function constGroup(entries) {
  const width = Math.max(...entries.map(([name]) => name.length));
  return ['const (', ...entries.map(([name, value]) => `\t${name.padEnd(width)} = ${value}`), ')'];
}

/** A struct's field lines, off `[json, goName, type, omitEmpty]` rows, their columns aligned as gofmt does. */
function structFields(fields) {
  const nameWidth = Math.max(...fields.map(([, goName]) => goName.length));
  const typeWidth = Math.max(...fields.map(([, , type]) => type.length));
  return fields.map(([json, goName, type, omit]) => {
    const tag = omit ? `json:"${json},omitempty"` : `json:"${json}"`;
    return `\t${goName.padEnd(nameWidth)} ${type.padEnd(typeWidth)} \`${tag}\``;
  });
}

/** A documented Go struct, as lines. */
const struct = (name, doc, fields) => [
  `// ${name} ${doc}`,
  `type ${name} struct {`,
  ...structFields(fields),
  '}',
];

/**
 * Runs a generator over its `[path, content]` outputs: writes them, or with
 * `--check` names every committed one that differs and exits 1. Call it only
 * under `require.main === module`: `require()` must not rewrite the committed
 * file, or the spec that compares it with a fresh render would compare that
 * render with itself.
 */
function emit(what, outputs) {
  const shown = (path) => relative(process.cwd(), path);
  if (process.argv.includes('--check')) {
    const stale = outputs.filter(([path, output]) => readFileSync(path, 'utf8') !== output);
    for (const [path] of stale) {
      console.error(`${shown(path)} is stale; run pnpm --filter @oppenheimer/shared build`);
    }
    process.exit(stale.length === 0 ? 0 : 1);
  }
  for (const [path, output] of outputs) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, output, 'utf8');
    console.log(`${what} written to ${shown(path)}`);
  }
}

module.exports = { runnerPath, constGroup, structFields, struct, emit };
