import type { SkillPackageEntry, SkillPackageRefusal } from '../domain/bot-skill-package.policy';
import type { GithubFolderAddress } from '../domain/installed-skill.types';

/** A GitHub folder read at one commit: its files, or why they were not downloaded. */
export type GithubSkillFolderRead =
  | {
      ok: true;
      /** The commit the address's ref resolved to, or the one asked for. */
      revision: string;
      entries: SkillPackageEntry[];
    }
  | { ok: false; revision: string; refusal: SkillPackageRefusal };

export interface GithubSkillSourcePort {
  /**
   * The folder's files at `revision` when one is given (an install of what a
   * preview showed), or at the commit the address's ref points at now. Its
   * listing is checked against the package limits before any file is
   * downloaded, and a symlink is marked, never followed.
   */
  readFolder(address: GithubFolderAddress, revision?: string): Promise<GithubSkillFolderRead>;
}
