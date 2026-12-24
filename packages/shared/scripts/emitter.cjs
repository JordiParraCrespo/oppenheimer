/**
 * What the `emit-*.cjs` generators share: where the runner's generated files
 * live, and the Go they write by hand-kept gofmt rules. Each generator keeps
 * what is its own: the schema it reads and the file it renders. `generate.cjs`
 * runs them.
 */
const { join } = require('node:path');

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

module.exports = { runnerPath, constGroup, structFields, struct };
