// A change is graded with the repository's own checks: where it edits one, the
// base's copy is laid in its place until they have run. What the author had
// lies in the checkout's git folder meanwhile, beside a list of it, because a
// grade that is killed gives nothing back: the next one finds both there.
// `checkout.test.mjs` proves it.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

const LIST = 'list.json';

const quietly = { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' };
const git = (dir, ...args) =>
  execFileSync('git', ['--literal-pathspecs', ...args], { ...quietly, cwd: dir }).trim();

/** Where a grade of the checkout at `dir` keeps what it has taken. */
const folderOf = (dir) =>
  git(dir, 'rev-parse', '--path-format=absolute', '--git-path', 'taken-by-a-grade');

/** A link that leads nowhere is there too, and nothing is below a file. */
function isThere(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lays the base's copy in the place of each of `paths`, files of `change`, and
 * answers the function that gives the author's back. The end of this process
 * calls it too, whatever ends it, short of a kill.
 */
export function setAside(dir, change, paths) {
  const folder = folderOf(dir);
  // `kept` is the name of the author's copy in there, null for a file they deleted.
  const list = paths.map((path, i) => ({
    path,
    kept: change.written.includes(path) ? String(i) : null,
  }));
  // The folder appears with its list whole, and never over the one of another grade. With nothing
  // to take it is made as well: a grade that read the checkout while another had the author's files
  // out found no edit, and has to end here.
  const made = mkdtempSync(`${folder}-`);
  writeFileSync(join(made, LIST), JSON.stringify({ grader: process.pid, base: change.base, list }));
  renameSync(made, folder);
  const giveBack = () => {
    process.off('exit', giveBack);
    putBack(dir, folder, list);
    rmSync(folder, { recursive: true });
  };
  process.on('exit', giveBack);
  try {
    for (const { path, kept } of list) if (kept) renameSync(join(dir, path), join(folder, kept));
    const ofTheBase = paths.filter((path) => !change.added.includes(path));
    // `checkout` would also change what the author has staged.
    if (ofTheBase.length > 0)
      git(dir, 'restore', `--source=${change.base}`, '--worktree', '--', ...ofTheBase);
  } catch (error) {
    giveBack();
    throw error;
  }
  return giveBack;
}

/** The ones that are not as the author had them: a kill may come before all are taken. */
const stillOut = (dir, folder, list) =>
  list.filter(({ path, kept }) => isThere(kept ? join(folder, kept) : join(dir, path)));

function putBack(dir, folder, list) {
  const out = stillOut(dir, folder, list);
  // All of the base's go first: it may have a folder where the author has a file.
  for (const { path } of out)
    if (isThere(join(dir, path))) rmSync(join(dir, path), { recursive: true });
  for (const { path, kept } of out) {
    if (!kept) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    renameSync(join(folder, kept), join(dir, path));
  }
}

/**
 * Gives back what a killed grade had taken, and answers the paths. It stops
 * where that grade still runs, and where somebody wrote a file since: then both
 * copies are work, and a person says which one counts.
 */
export function recover(dir) {
  const folder = folderOf(dir);
  if (!existsSync(join(folder, LIST))) return [];
  const { grader, base, list } = JSON.parse(readFileSync(join(folder, LIST), 'utf8'));
  if (isGrading(grader))
    throw new Error(`Process ${grader} is grading ${dir}: wait until it has ended`);
  const out = stillOut(dir, folder, list);
  const rewritten = out.filter(({ path }) => isWrittenSince(dir, base, path));
  const untouched = out.filter((file) => !rewritten.includes(file));
  putBack(dir, folder, untouched);
  if (rewritten.length > 0) throw new Error(rewrittenText(dir, folder, rewritten));
  rmSync(folder, { recursive: true });
  return out.map(({ path }) => path);
}

/**
 * Whether that process is still at it: a number is given to another program
 * once it is free. Where `ps` does not say, one that lives counts as the grade:
 * to wait for nothing costs less than to take the checks from under it.
 */
function isGrading(pid) {
  if (!isAlive(pid)) return false;
  try {
    // `-ww`: a long command is cut to the width of the window without it.
    const command = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], quietly);
    return command.includes('run.mjs');
  } catch {
    return true;
  }
}

function isAlive(pid) {
  try {
    // No signal is sent: 0 only asks. Another user's process may not be asked, and is there.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Whether what lies there is something else than the base's copy, which the grade had laid. */
function isWrittenSince(dir, base, path) {
  if (!isThere(join(dir, path))) return false;
  try {
    return git(dir, 'rev-parse', `${base}:${path}`) !== git(dir, 'hash-object', '--', path);
  } catch {
    // The base has no such file, or it is a folder by now.
    return true;
  }
}

function rewrittenText(dir, folder, rewritten) {
  const files = rewritten.map(
    ({ path, kept }) =>
      `  ${path} (${kept ? `what was there: ${join(folder, kept)}` : 'deleted then'})`,
  );
  return `A grade of ${dir} was killed, and these were written again after it had taken them:
${files.join('\n')}
Put each as it should be, delete ${folder}, and grade again`;
}
