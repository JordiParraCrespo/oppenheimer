#!/usr/bin/env node
// PreToolUse hook on Bash: refuse the git commands that publish to the wrong
// place, destroy work, or stage more than was meant. Exit 2 blocks the call
// and hands the message on stderr back to the agent.
//
// The policy, one list for both enforcers:
//
// - a push to main or master (`git push origin main`, `HEAD:main`, `+master`,
//   `refs/heads/main`, `--all`, `--mirror`): work goes on a branch and reaches
//   main through a pull request;
// - a force push (`--force`, `-f`, `--force-with-lease`, a `+refspec`);
// - deleting a remote branch (`--delete`, `-d`, a `:refspec`);
// - `git reset --hard`, and deleting a branch unmerged (`git branch -D`,
//   `--delete --force`);
// - `git add` (or `git stage`) of everything: `-A`, `--all`, `.`, `./`, `*`,
//   `:/`; stage files by name, so nothing nobody read (a secret, another
//   session's work) rides along;
// - `git add` of an env file: `.env`, `.env.local`, `.env.<anything>`, except
//   the committed `.env.example`, which documents them.
//
// `.claude/settings.json` denies most of these commands too, but its rules are
// glob prefixes over the raw command line: `git -C repo push --force`, `git -c
// k=v push`, a quoted argument or a second command after `&&` slips past them.
// They stay as the first line; this hook is the precise check. It parses the
// command the way a shell splits it (quotes, escapes, `&&` `||` `;` `|` `&`,
// newlines, subshells, `$(...)`, here-documents), skips leading `VAR=value`
// words and what runs the command after it, such as `env`, `timeout 60` or the
// `do` of a loop, then git's global options
// (`-C <path>`, `-c <k=v>`, `--git-dir=…`, `--no-pager`, …) to find the
// subcommand, and honours `--`. The parser is shared: with it
// `screenshot-guard.mjs` finds the pushes and the `gh pr` commands of a line and
// the checkout each runs in, for both push guards, and `rules-first.mjs` the
// documents that a line prints.
// `.agents/hooks/git-guard.test.mjs` holds the cases.

import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { isMain } from './is-main.mjs';

const SEPARATORS = new Set(['&&', '||', ';', '|', '&', '\n', '(', ')', '$(', '`']);
/**
 * Words that run the command after them, the shell's own among them, each with those of its options
 * that take the next word as their value.
 */
const WRAPPERS = new Map([
  ...['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{'].map((word) => [word, []]),
  ...['builtin', 'command', 'nohup', 'setsid', 'time'].map((word) => [word, []]),
  ['env', ['-u', '-C']],
  ['exec', ['-a']],
  ['nice', ['-n']],
  ['sudo', ['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U']],
  ['timeout', ['-k', '-s']],
]);
/** git's global options that take the next word as their value. */
const GLOBAL_WITH_VALUE = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--exec-path',
  '--list-cmds',
  '--attr-source',
]);
const PROTECTED = new Set(['main', 'master']);

/**
 * Split a command line into words, shell style, with every separator as a
 * word of its own. Quotes group and are removed, a backslash escapes the next
 * character, and `$(` and a backtick open a nested command.
 */
export function tokenize(line) {
  const words = [];
  let word = '';
  let quoted = false;
  const flush = () => {
    if (word !== '' || quoted) words.push(word);
    word = '';
    quoted = false;
  };
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const pair = line.slice(i, i + 2);
    if (char === "'") {
      const end = line.indexOf("'", i + 1);
      word += end === -1 ? line.slice(i + 1) : line.slice(i + 1, end);
      quoted = true;
      i = end === -1 ? line.length : end;
    } else if (char === '"') {
      quoted = true;
      for (i += 1; i < line.length && line[i] !== '"'; i += 1) {
        if (line[i] === '\\' && i + 1 < line.length) i += 1;
        word += line[i];
      }
    } else if (char === '\\') {
      if (line[i + 1] === '\n') i += 1;
      else if (i + 1 < line.length) word += line[++i];
    } else if (pair === '&&' || pair === '||' || pair === '$(') {
      flush();
      words.push(pair);
      i += 1;
    } else if (SEPARATORS.has(char)) {
      flush();
      words.push(char);
    } else if (char === '#' && word === '' && !quoted) {
      while (i < line.length && line[i] !== '\n') i += 1;
      i -= 1;
    } else if (/\s/.test(char)) {
      flush();
    } else {
      word += char;
    }
  }
  flush();
  return words;
}

/** A here-document: its line from the `<<` on, a quote before the marker, the marker, the text. */
const HERE_DOCUMENT =
  /((?<!<)<<-?[ \t]*(['"\\]?)(?<marker>[\w-]+).*\n)((?:.*\n)*?)\t*\k<marker>(?=\n|$)/g;

/** What has a shell run a text that it reads, or that is one of its words. */
const GIVES_TO_A_SHELL = ['eval', 'source', '.', 'at', 'batch', 'parallel'];

/** Whether `words` run a shell, or give a text or a file to the one that reads them. */
function runsShell(words) {
  const program = words[programAt(words)] ?? '';
  // One that is given by its path or a variable can be a shell, or a script that the line wrote.
  if (/[/$]/.test(program) || GIVES_TO_A_SHELL.includes(program)) return true;
  return words.some((word) => /^((ba|c|da|fi|k|s|tc|z)?sh|su)$/.test(basename(word)));
}

/**
 * The simple commands in `line`, each as its words, separators dropped. The text
 * of a here-document is no part of the line: a quote mark in it opens no quotes.
 * Its commands come after those of the line, where the line runs a shell, and also
 * where the marker has no quotes: the shell that reads the line runs a `$(…)` in
 * such a text, so all of its lines count.
 */
export function commands(line) {
  const texts = [];
  const rest = line.replace(HERE_DOCUMENT, (_, opening, quote, marker, text) => {
    texts.push({ quote, text });
    // A shell needs no space before the `<<`: `bash<<EOF` runs `bash`.
    return ` ${opening}`;
  });
  const result = [[]];
  for (const word of tokenize(rest)) {
    if (SEPARATORS.has(word)) result.push([]);
    else result.at(-1).push(word);
  }
  const hasShell = result.some(runsShell);
  const scripts = texts.filter(({ quote }) => quote === '' || hasShell);
  result.push(...scripts.flatMap(({ text }) => commands(text)));
  return result.filter((words) => words.length > 0);
}

/** Where the program in `words` starts, past `VAR=value` words and wrappers. */
function programAt(words) {
  let i = 0;
  for (;;) {
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i += 1;
    const withValue = WRAPPERS.get(words[i]);
    if (!withValue) break;
    const isTimed = words[i] === 'timeout';
    i += 1;
    while (i < words.length && words[i].startsWith('-')) i += withValue.includes(words[i]) ? 2 : 1;
    // How long comes before the command.
    if (isTimed) i += 1;
  }
  return i;
}

/**
 * `{ subcommand, args, directories }` when `words` runs git, after its global
 * options; else undefined. `directories` are its `-C` values, in order (each
 * relative to the one before).
 */
export function gitInvocation(words) {
  let i = programAt(words);
  if (i >= words.length || basename(words[i]) !== 'git') return undefined;
  i += 1;
  const directories = [];
  while (i < words.length && words[i].startsWith('-')) {
    const option = words[i];
    if (option === '-C' && i + 1 < words.length) directories.push(words[i + 1]);
    i += GLOBAL_WITH_VALUE.has(option) ? 2 : 1;
  }
  if (i >= words.length) return undefined;
  return { subcommand: words[i], args: words.slice(i + 1), directories };
}

/** `gh`'s global options that take the next word as their value. */
const GH_WITH_VALUE = new Set(['-R', '--repo', '--hostname']);

/**
 * `{ group, action, args }` when `words` runs the GitHub CLI (`gh pr create`
 * → group `pr`, action `create`), after its global options; else undefined.
 */
export function ghInvocation(words) {
  let i = programAt(words);
  if (i >= words.length || basename(words[i]) !== 'gh') return undefined;
  i += 1;
  while (i < words.length && words[i].startsWith('-')) {
    i += GH_WITH_VALUE.has(words[i]) ? 2 : 1;
  }
  if (i >= words.length) return undefined;
  return { group: words[i], action: words[i + 1], args: words.slice(i + 2) };
}

/**
 * The simple commands in `line`, each with the directory it runs in: `cwd`,
 * moved by every `cd`/`pushd` before it in the line. A `cd` the line does not
 * spell out (`cd $DIR`, `cd -`, `cd "$(…)"`) leaves `directory` null from
 * there on. A subshell's `cd` is followed past its `)`, which errs toward the
 * directory the line was heading for.
 */
export function located(line, cwd) {
  let directory = cwd;
  return commands(line).map((words) => {
    const here = { words, directory };
    const i = programAt(words);
    if (words[i] === 'cd' || words[i] === 'pushd') {
      const target = words.slice(i + 1).find((word) => word === '-' || !word.startsWith('-'));
      directory = moveTo(directory, target);
    }
    return here;
  });
}

/** Where `cd target` from `directory` lands, or null when the line cannot say. */
export function moveTo(directory, target) {
  const home = process.env.HOME;
  if (target === undefined) return home ?? null;
  if (directory === null || target === '-' || /[$`]/.test(target)) return null;
  if (target === '~' || target.startsWith('~/')) {
    return home ? resolve(home, target.slice(2)) : null;
  }
  if (target.startsWith('~')) return null;
  return resolve(directory, target);
}

/** `git push` options whose value is the next word, so it is not read as the remote. */
const PUSH_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

/** Options and operands, with `--` ending the options. */
function split(args, withValue = new Set()) {
  const options = [];
  const operands = [];
  let ended = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!ended && arg === '--') ended = true;
    else if (!ended && arg.startsWith('-') && arg !== '-') {
      options.push(arg);
      if (withValue.has(arg)) i += 1;
    } else operands.push(arg);
  }
  return { options, operands };
}

/**
 * Whether a short-option cluster (`-fu`) or a long option names `short` or
 * `long`. git takes any unambiguous prefix of a long option (`--delet`), so a
 * prefix of two letters or more counts as the option.
 */
function has(options, short, ...long) {
  return options.some(
    (option) =>
      long.some((name) => {
        const given = option.split('=')[0];
        return given === name || (given.length >= 4 && name.startsWith(given));
      }) ||
      (short && /^-[A-Za-z]+$/.test(option) && option.slice(1).includes(short)),
  );
}

function refName(ref) {
  return ref.replace(/^(?:refs\/)?heads\//, '');
}

function checkPush(args) {
  const { options, operands } = split(args, PUSH_WITH_VALUE);
  if (has(options, 'f', '--force', '--force-with-lease', '--force-if-includes')) {
    return 'Do not force push. Push new commits, or ask the person to force push themselves.';
  }
  if (has(options, 'd', '--delete') || has(options, null, '--prune')) {
    return 'Do not delete remote branches. Ask the person to.';
  }
  if (has(options, null, '--all', '--mirror', '--branches')) {
    return 'Do not push every branch: it includes main. Push your branch by name.';
  }
  // The first operand is the remote; the rest are refspecs.
  for (const refspec of operands.slice(1)) {
    if (refspec.startsWith('+')) {
      return 'Do not force push (a +refspec). Push new commits instead.';
    }
    const colon = refspec.indexOf(':');
    if (colon === 0) return 'Do not delete remote branches (a :refspec). Ask the person to.';
    const destination = refName(colon === -1 ? refspec : refspec.slice(colon + 1));
    if (/[*{]/.test(refspec)) {
      return 'Do not push a pattern: it can name main. Push your branch by name.';
    }
    if (PROTECTED.has(destination)) {
      return 'Do not push to main or master. Push a branch and open a pull request (the steward skill).';
    }
  }
  return undefined;
}

function checkAdd(args) {
  const { options, operands } = split(args);
  if (has(options, 'A', '--all', '--no-ignore-removal')) {
    return 'Do not stage everything (git add -A / --all / . / *). Stage the files you changed by path.';
  }
  for (const pathspec of operands) {
    const path = pathspec.replace(/^:\((?:top|literal|glob|icase)\)/, '');
    // `.`, `./`, `././`, `*`, `:/` and `:(top)` all name the whole tree.
    if (['*', ':/', ':'].includes(path) || /^(\.\/)*\.?\/?$/.test(path)) {
      return 'Do not stage everything (git add -A / --all / . / *). Stage the files you changed by path.';
    }
    const name = basename(path);
    if ((name === '.env' || name.startsWith('.env.') || name === '.env*') && name !== '.env.example') {
      return `Do not stage ${pathspec}: env files hold secrets. Only .env.example is committed.`;
    }
  }
  return undefined;
}

function checkReset(args) {
  return split(args).options.includes('--hard')
    ? 'Do not run git reset --hard: it discards work. Ask the person, or stash.'
    : undefined;
}

function checkBranch(args) {
  const { options } = split(args);
  const forcedDelete =
    has(options, 'D') ||
    (has(options, 'd', '--delete') && has(options, 'f', '--force'));
  return forcedDelete
    ? 'Do not force-delete a branch (git branch -D). Ask the person to.'
    : undefined;
}

const CHECKS = { push: checkPush, add: checkAdd, stage: checkAdd, reset: checkReset, branch: checkBranch };

/** Why `line` is refused, or undefined when it may run. */
export function verdict(line) {
  for (const words of commands(line)) {
    const git = gitInvocation(words);
    const check = git && CHECKS[git.subcommand];
    const reason = check?.(git.args);
    if (reason) return reason;
  }
  return undefined;
}

function main() {
  let command;
  try {
    command = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.command;
  } catch {
    process.exit(0);
  }
  if (typeof command !== 'string' || command === '') process.exit(0);
  const reason = verdict(command);
  if (reason) {
    process.stderr.write(`BLOCKED: ${reason}\n`);
    process.exit(2);
  }
  process.exit(0);
}

if (isMain(import.meta.url)) main();
