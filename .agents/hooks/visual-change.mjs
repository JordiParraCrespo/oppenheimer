// What counts as a change to what the console shows, and a fingerprint of
// that change. The one definition: the screenshot guard
// (`screenshot-guard.mjs`, which asks it before a push or a pull request is
// opened or updated), the camera (`scripts/stack/screens.mjs`) and the
// pr-screenshots eval all import it.
//
// The fingerprint is a hash of each visual file the branch changes, by what
// it says: a script with its comments taken out and its layout reprinted, a
// stylesheet without comments or runs of whitespace, JSON parsed. Screenshots
// record it when they are taken; they are of this code while it still
// matches. Committing, a checkout, `touch`, a comment edited or most of a
// reformat leave it alone; an edit to the code or the copy, or a merge that
// brings one, does not. A file that does not parse is hashed as it is.

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { branchBase, git, parentsOfNext, refreshMain, textOf } from './branch.mjs';

/** Paths whose change shows on screen: the console, the platform kit, the design system, the copy. */
export const VISUAL = [
  /^apps\/web\/src\//,
  /^apps\/web\/public\//,
  /^apps\/web\/index\.html$/,
  /^packages\/frontend\/web\/src\//,
  /^packages\/frontend\/design-system\/web\/src\//,
  /^packages\/translations\/(?!scripts\/)/,
];
/** Beside them, but never on screen: tests, stories, docs. */
export const NOT_VISUAL = [/\/__tests__\//, /\.(spec|test|stories)\.[cm]?[jt]sx?$/, /\.md$/];

/** Whether a repo-relative path is one whose change shows on screen. */
export function isVisual(path) {
  return VISUAL.some((re) => re.test(path)) && !NOT_VISUAL.some((re) => re.test(path));
}

/**
 * The visual files the branch changes, committed or not, and their
 * fingerprint; null when there are none. Throws when there is no main.
 */
export function visualChange(root, options) {
  const { base, paths, fingerprintOf } = branchChange(root, options);
  const files = paths.filter(isVisual);
  return files.length > 0 ? { base, files, fingerprint: fingerprintOf(files) } : null;
}

/**
 * Where it is written why the change with this fingerprint does not show. Each has
 * a file of its own: the note of another branch, or a run of the camera, leaves it.
 */
export const noteOf = (fingerprint) => `.screenshots/not-visual-${fingerprint}.md`;

/**
 * What the branch changes as it is now: the `base` where it left main, the
 * `paths`, committed or not, the ones among them that are `untracked`, and
 * `fingerprintOf(files)` for any of them, which the verification guard
 * (`verify-guard.mjs`) asks for its own sets of paths. Parsing is nearly all
 * the time this takes, so each file is parsed once however many sets it is in,
 * and only when a set with it is asked for. Throws when there is no main.
 */
export function branchChange(root, { fetch = true } = {}) {
  if (fetch) refreshMain(root);
  const base = branchBase(root);
  const changed = (compared) => git(root, 'diff', '--name-only', '-z', compared).split('\0');
  const { pending, untracked } = pendingIn(root);
  // Git calls all that a merge brings in pending until its commit, and only some of it is the branch's.
  const isMerging = parentsOfNext(root).length > 1;
  const known = isMerging ? changed(base) : [...changed(`${base}..HEAD`), ...pending];
  const paths = [...new Set([...known, ...untracked])].filter(Boolean).sort();
  const digests = new Map();
  const digestOf = (path) => {
    if (!digests.has(path)) digests.set(path, digestIn(root, path));
    return digests.get(path);
  };
  const fingerprintOf = (files) => {
    const hash = createHash('sha256');
    for (const file of files) hash.update(`${file}\0${digestOf(file)}\n`);
    return hash.digest('hex').slice(0, 16);
  };
  return { base, paths, untracked, fingerprintOf };
}

/**
 * The paths with a change that is not committed, and the ones among them that
 * git does not know yet; of a file that was moved, the one it has now.
 */
function pendingIn(root) {
  const answers = git(root, 'status', '--porcelain', '-z', '--untracked-files=all').split('\0');
  const pending = [];
  const untracked = [];
  for (let at = 0; at < answers.length; at += 1) {
    const status = answers[at].slice(0, 2);
    const path = answers[at].slice(3);
    pending.push(path);
    if (status === '??') untracked.push(path);
    // The path it had is the next answer, with no status of its own.
    if (/[RC]/.test(status)) at += 1;
  }
  return { pending, untracked };
}

/** What the file at `path` says, as a hash. */
function digestIn(root, path) {
  const text = textOf(join(root, path));
  if (text === null) return 'deleted';
  return createHash('sha256').update(substance(path, text)).digest('hex');
}

let typescript;
/** The TypeScript compiler, from the checkout; null before `pnpm install`. */
function compiler() {
  if (typescript === undefined) {
    try {
      typescript = createRequire(import.meta.url)('typescript');
    } catch {
      typescript = null;
    }
  }
  return typescript;
}

/** A stylesheet without its comments, its whitespace runs one space; strings kept whole. */
function cssSubstance(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const end = text.indexOf(c, i + 1);
      const stop = end === -1 ? text.length : end + 1;
      out += text.slice(i, stop);
      i = stop - 1;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
      out += ' ';
    } else out += c;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * JSX text as React renders it: each line trimmed where it meets a line
 * break, blank lines dropped, the rest joined by one space.
 */
function jsxText(raw) {
  const lines = raw.split(/\r?\n/);
  return lines
    .map((line, i) => {
      let out = line;
      if (i > 0) out = out.replace(/^\s+/, '');
      if (i < lines.length - 1) out = out.replace(/\s+$/, '');
      return out;
    })
    .filter((line, i) => line !== '' || lines.length === 1 || i === 0)
    .filter(Boolean)
    .join(' ');
}

/**
 * A script's tokens, without what a comment or a reformat changes: comments
 * and whitespace (never tokens), the quotes around a string, semicolons, a
 * trailing comma, the parentheses a formatter wraps around JSX. JSX text is
 * kept as React renders it, so copy still counts.
 */
function scriptTokens(ts, source) {
  const K = ts.SyntaxKind;
  const out = [];
  const isJsx = (node) =>
    node.kind === K.JsxElement || node.kind === K.JsxSelfClosingElement || node.kind === K.JsxFragment;
  const visit = (node) => {
    // A doc comment is parsed into nodes of its own; it is still a comment.
    if (node.kind >= K.FirstJSDocNode && node.kind <= K.LastJSDocNode) return;
    if (node.kind === K.ParenthesizedExpression && isJsx(node.expression)) return visit(node.expression);
    if (node.kind === K.JsxText) {
      const text = jsxText(node.text);
      if (text) out.push(`jsx:${text}`);
      return;
    }
    if (node.kind === K.StringLiteral || node.kind === K.NoSubstitutionTemplateLiteral) {
      out.push(`str:${node.text}`);
      return;
    }
    const children = node.getChildren(source);
    if (children.length > 0) {
      for (const child of children) visit(child);
      return;
    }
    if (node.kind === K.SemicolonToken || node.kind === K.EndOfFileToken) return;
    const text = node.getText(source);
    if (text) out.push(text);
  };
  visit(source);
  const closers = new Set([')', ']', '}']);
  return out.filter((token, i) => !(token === ',' && closers.has(out[i + 1]))).map((t) => JSON.stringify(t)).join('\n');
}

/**
 * What a file says, for the fingerprint: the parts a comment or a reformat
 * cannot change. A script is its tokens (`scriptTokens`), a stylesheet is
 * read without comments, JSON is parsed. One that does not parse, and any
 * other kind of file, is taken as it is.
 */
export function substance(file, text) {
  const ts = /\.[cm]?[jt]sx?$/.test(file) ? compiler() : null;
  if (ts) {
    const kind = file.endsWith('.tsx')
      ? ts.ScriptKind.TSX
      : file.endsWith('.jsx')
        ? ts.ScriptKind.JSX
        : /\.[cm]?ts$/.test(file)
          ? ts.ScriptKind.TS
          : ts.ScriptKind.JS;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    if (source.parseDiagnostics?.length) return text;
    return scriptTokens(ts, source);
  }
  if (file.endsWith('.css')) return cssSubstance(text);
  if (file.endsWith('.json')) {
    try {
      return JSON.stringify(JSON.parse(text));
    } catch {
      return text;
    }
  }
  return text;
}
