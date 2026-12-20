import { type BotActor, userActor } from './bot.types';
import type { GithubFolderAddress, InstalledSkillOrigin } from './installed-skill.types';

/**
 * Who an edit to a skill is written as. A skill installed from elsewhere
 * stays the person's whoever edits it: otherwise one fix the person asked the
 * bot for would hand it to the bot for good, and the bot could change it
 * unasked from then on. Every command that rewrites a skill's words asks
 * this, with the origin it loaded, and hands the answer to the entity.
 */
export function installedSkillAuthor(
  origin: Pick<InstalledSkillOrigin, 'installedById'> | null,
  actor: BotActor,
): BotActor {
  if (!origin || actor.kind === 'user') return actor;
  return userActor(origin.installedById);
}

const SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * A GitHub folder's address as a person pastes it: the repository
 * (`https://github.com/owner/repo`), a folder on a branch, tag or commit
 * (`…/tree/<ref>/<path>`), or a `SKILL.md` in one (`…/blob/<ref>/<path>/SKILL.md`).
 * A ref holding a slash cannot be told from the path, so the first segment
 * after `tree` is the ref; a branch named `release/2` is reached through its
 * commit. Null for anything else, a non-GitHub host or a path that climbs.
 */
export function parseGithubFolderAddress(address: string): GithubFolderAddress | null {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(url.hostname)) {
    return null;
  }
  let parts: string[];
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const [owner, rawRepo, kind, ref, ...rest] = parts;
  if (!owner || !rawRepo) return null;
  const repo = rawRepo.replace(/\.git$/, '');
  if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return null;
  if (kind === undefined) return { owner, repo, ref: null, path: '' };
  if ((kind !== 'tree' && kind !== 'blob') || !ref) return null;
  const segments = kind === 'blob' && rest.at(-1) === 'SKILL.md' ? rest.slice(0, -1) : rest;
  if (kind === 'blob' && segments.length === rest.length) return null;
  if (segments.some((segment) => segment === '..' || segment === '.' || /\p{Cc}/u.test(segment))) {
    return null;
  }
  return { owner, repo, ref, path: segments.join('/') };
}
